import {
  afterNextRender,
  Component,
  computed,
  effect,
  inject,
  Injector,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { orderByChild, query, ref } from 'firebase/database';
import { environment } from '../../environments/environment';
import { AuthService } from '../realtime-data/auth.service';
import { DATABASE, listResource } from '../realtime-data/firebase';
import { googleCalendarUrl } from '../shared/calendar';
import { tickingClock } from '../shared/server-clock';
import { volunteerSignUpsOpen } from '../shared/volunteer-sign-ups-open';
import {
  byStart,
  DETAILS_LIMITS,
  Shift,
  shiftCalendarEvent,
  shiftIcsPath,
  shiftStarted,
  shiftTimes,
  shortDayLabel,
  signUpProblem,
  VolunteerDetails,
  VolunteerRole,
  volunteerSignUpsClose,
  VolunteerState,
} from '../shared/volunteering';

/**
 * /volunteer: anyone can browse the Roles and their Shifts, with how full each one is (never who's
 * on it). Signing up takes a Google sign-in; the first Sign-up asks for a name, phone and note, and
 * later ones take a tap. Signed-in Volunteers see their own Shifts, to add to a calendar or cancel
 * until they start. The server checks and saves every change (see volunteer-routes.ts).
 */
@Component({
  template: `
    <section class="volunteer">
      <h2>Volunteer at DevFestMN {{ year }}</h2>
      <p class="intro">
        DevFestMN is run by volunteers, and the day goes well because of people like you. Pick a
        shift that suits you, from setting up to checking people in to cleaning up.
      </p>

      @if (auth.email(); as email) {
        <p class="who muted">
          Signed in as {{ email }}.
          <button type="button" class="link" (click)="auth.logout()">Sign out</button>
        </p>
      }

      @if (error(); as error) {
        <p class="error" role="alert">{{ error }}</p>
      }

      @if (myShifts().length) {
        <div class="card mine">
          <h3>Your shifts</h3>
          <ul class="shifts">
            @for (shift of myShifts(); track shift.$key) {
              <li>
                <div class="what">
                  <strong>{{ roleName(shift.role) }}</strong>
                  <span>{{ day(shift.start) }}, {{ times(shift) }}</span>
                </div>
                <div class="actions">
                  <a [href]="googleUrl(shift)" target="_blank" rel="noopener">Google Calendar</a>
                  <a [href]="icsPath(shift.$key)">Apple or Outlook</a>
                  @if (started(shift)) {
                    <span class="muted">Started</span>
                  } @else if (cancelling() === shift.$key) {
                    <button type="button" class="warn" [disabled]="busy()" (click)="cancel(shift)">
                      Yes, cancel
                    </button>
                    <button type="button" class="link" (click)="cancelling.set(null)">
                      Keep it
                    </button>
                  } @else {
                    <button type="button" class="link" (click)="cancelling.set(shift.$key)">
                      Cancel
                    </button>
                  }
                </div>
              </li>
            }
          </ul>

          @if (me()?.profile; as profile) {
            @if (editing()) {
              <ng-container *ngTemplateOutlet="detailsForm" />
            } @else {
              <p class="details muted">
                We'll reach you as {{ profile.name }}
                @if (profile.phone) {
                  at {{ profile.phone }}
                }
                and {{ me().email }}.
                <button type="button" class="link" (click)="editDetails()">Change</button>
              </p>
            }
          }
        </div>
      }

      @if (!open()) {
        @if (over()) {
          <p class="card">
            Thanks to everyone who volunteered at DevFestMN {{ year }}! Sign-ups are closed.
          </p>
        } @else {
          <p class="card">
            Volunteer sign-ups aren't open yet. Email
            <a [href]="'mailto:' + contactEmail + '?subject=Volunteering'">{{ contactEmail }}</a>
            and we'll let you know when they are.
          </p>
        }
      } @else if (!openRoles().length) {
        <p class="card">
          @if (shifts.loaded()) {
            There are no shifts to sign up for right now. Check back soon!
          } @else {
            Loading shifts…
          }
        </p>
      } @else {
        @if (auth.signInStep() === 'confirm') {
          <p class="notice" role="status">Tap Sign up again to sign in with Google.</p>
        }
        @for (group of openRoles(); track group.role.$key) {
          <div class="card role">
            <h3>{{ group.role.name }}</h3>
            @if (group.role.description) {
              <p class="description">{{ group.role.description }}</p>
            }
            <ul class="shifts">
              @for (shift of group.shifts; track shift.$key) {
                <li>
                  <div class="what">
                    <strong>{{ day(shift.start) }}</strong>
                    <span>{{ times(shift) }}</span>
                  </div>
                  <div class="actions">
                    @if (filled(shift) !== undefined) {
                      <span class="fill" [class.full]="filled(shift) >= shift.needed">
                        {{ filled(shift) }} of {{ shift.needed }} filled
                      </span>
                    }
                    @if (isMine(shift)) {
                      <span class="on-it">✓ You're on it</span>
                    } @else if (filled(shift) >= shift.needed) {
                      <span class="muted">Full</span>
                    } @else {
                      <button
                        type="button"
                        [disabled]="busy() || !!problem(shift)"
                        (click)="signUp(shift)"
                      >
                        Sign up
                      </button>
                    }
                  </div>
                  @if (
                    !isMine(shift) && filled(shift) < shift.needed && problem(shift);
                    as problem
                  ) {
                    <p class="why muted">{{ problem }}</p>
                  }
                  @if (asking() === shift.$key) {
                    <ng-container *ngTemplateOutlet="detailsForm" />
                  }
                </li>
              }
            </ul>
          </div>
        }
      }

      <ng-template #detailsForm>
        <form class="details-form" (submit)="$event.preventDefault(); saveDetails()">
          @if (asking()) {
            <p>
              The first time, tell us how to reach you. We'll only use this about volunteering, and
              only organizers see it.
            </p>
          }
          <label>
            Name
            <input
              name="name"
              autocomplete="name"
              required
              [maxLength]="limits.name"
              [value]="draft().name"
              (input)="setDraft('name', $event)"
            />
          </label>
          <label>
            Phone <span class="muted">(optional, for the day of the event)</span>
            <input
              name="phone"
              type="tel"
              autocomplete="tel"
              [maxLength]="limits.phone"
              [value]="draft().phone ?? ''"
              (input)="setDraft('phone', $event)"
            />
          </label>
          <label>
            Anything we should know? <span class="muted">(optional)</span>
            <textarea
              name="note"
              rows="2"
              [maxLength]="limits.note"
              [value]="draft().note ?? ''"
              (input)="setDraft('note', $event)"
            ></textarea>
          </label>
          <div class="form-actions">
            <button type="submit" [disabled]="busy()">
              {{ asking() ? 'Sign up' : 'Save' }}
            </button>
            <button type="button" class="link" (click)="asking.set(null); editing.set(false)">
              Never mind
            </button>
          </div>
        </form>
      </ng-template>
    </section>
  `,
  styles: `
    .volunteer {
      max-width: 760px;
      margin: 0 auto;
    }
    .intro {
      margin-bottom: 16px;
    }
    .card {
      text-align: left;
      margin: 16px 0;
      padding: 16px 20px;
      border: 1px solid var(--color-border);
      border-radius: 8px;
      background: var(--color-bg);
    }
    .mine {
      border-color: #0066cc;
    }
    h3 {
      margin: 0 0 4px;
    }
    .description {
      margin: 0 0 8px;
      white-space: pre-line;
    }
    .shifts {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .shifts li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 4px 16px;
      padding: 10px 0;
      border-top: 1px solid var(--color-border);
    }
    .shifts li:first-child {
      border-top: none;
    }
    .what {
      display: flex;
      flex-wrap: wrap;
      gap: 0 12px;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
    }
    .actions button {
      margin: 0;
    }
    .fill.full,
    .muted {
      color: var(--color-text-muted);
    }
    .on-it {
      color: #2e7d32;
      font-weight: bold;
    }
    .why {
      flex-basis: 100%;
      margin: 0;
      font-size: 14px;
    }
    button.link {
      margin: 0;
      padding: 0;
      background: none;
      color: var(--color-heading);
      text-decoration: underline;
      font-weight: normal;
      font-size: inherit;
    }
    button.warn {
      background-color: #c62828;
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
    .details-form {
      flex-basis: 100%;
      margin: 8px 0 4px;
      padding: 12px 16px;
      border-radius: 8px;
      background: var(--color-surface);
    }
    .details-form p {
      margin: 0 0 8px;
    }
    .details-form label {
      display: block;
      margin: 0 0 10px;
    }
    .details-form input,
    .details-form textarea {
      display: block;
      width: 100%;
      margin-top: 4px;
      padding: 8px;
      font: inherit;
      color: var(--color-text);
      background: var(--color-bg);
      border: 1px solid var(--color-border-soft);
      border-radius: 4px;
    }
    .form-actions {
      display: flex;
      align-items: center;
      gap: 16px;
    }
    .details {
      margin: 12px 0 0;
    }
    .error {
      color: #c62828;
    }
  `,
  imports: [NgTemplateOutlet],
})
export class VolunteerComponent {
  auth = inject(AuthService);
  private db = inject(DATABASE);

  year = environment.year;
  contactEmail = environment.contactEmail;
  limits = DETAILS_LIMITS;

  open = volunteerSignUpsOpen();
  private now = tickingClock();
  over = computed(() => this.now() > volunteerSignUpsClose().getTime());

  roles = listResource<VolunteerRole>(
    () => query(ref(this.db, `devfest${this.year}/volunteerRoles`), orderByChild('order')),
    '$key',
    { transferKey: `volunteerRoles-${this.year}` },
  );
  shifts = listResource<Shift>(() => ref(this.db, `devfest${this.year}/volunteerShifts`), '$key', {
    transferKey: `volunteerShifts-${this.year}`,
  });

  /** Fill counts, and the signed-in Volunteer's own details and Shifts, from the server. */
  private state = signal<VolunteerState | null>(null);
  me = computed(() => this.state()?.me);
  private mine = computed(() => this.me()?.shifts ?? []);

  busy = signal(false);
  error = signal('');
  /** The Shift waiting on a first-time Volunteer's details. */
  asking = signal<string | null>(null);
  /** Whether the Volunteer is changing their details. */
  editing = signal(false);
  /** The Shift whose Cancel is waiting to be confirmed. */
  cancelling = signal<string | null>(null);
  draft = signal<VolunteerDetails>({ name: '' });

  /** Roles with Shifts that haven't started, each in time order. */
  openRoles = computed(() => {
    const now = this.now();
    return this.roles()
      .map((role) => ({
        role,
        shifts: this.shifts()
          .filter((shift) => shift.role === role.$key && !shiftStarted(shift, now))
          .sort(byStart),
      }))
      .filter((group) => group.shifts.length);
  });

  myShifts = computed(() =>
    this.shifts()
      .filter((shift) => this.mine().includes(shift.$key))
      .sort(byStart),
  );

  private injector = inject(Injector);

  constructor() {
    afterNextRender(() => {
      // Again whenever someone signs in or out.
      effect(
        () => {
          this.auth.email();
          untracked(() => void this.load());
        },
        { injector: this.injector },
      );
    });
  }

  roleName(key: string) {
    return this.roles().find((role) => role.$key === key)?.name ?? 'Volunteer';
  }

  day = shortDayLabel;
  times = shiftTimes;
  icsPath = shiftIcsPath;

  started(shift: Shift) {
    return shiftStarted(shift, this.now());
  }

  filled(shift: Shift): number | undefined {
    const state = this.state();
    return state ? (state.filled[shift.$key] ?? 0) : undefined;
  }

  isMine(shift: Shift) {
    return this.mine().includes(shift.$key);
  }

  /** Why the signed-in Volunteer can't take this Shift; nothing for someone not signed in yet. */
  problem(shift: Shift) {
    if (!this.me()) return undefined;
    return signUpProblem({
      shift,
      shifts: this.shifts(),
      mine: this.mine(),
      filled: this.filled(shift) ?? 0,
      now: this.now(),
      roleName: (key) => this.roleName(key),
    });
  }

  googleUrl(shift: Shift) {
    const role = this.roles().find((item) => item.$key === shift.role);
    return googleCalendarUrl(shiftCalendarEvent(shift, role));
  }

  setDraft(key: keyof VolunteerDetails, event: Event) {
    const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.draft.update((draft) => ({ ...draft, [key]: value }));
  }

  editDetails() {
    this.draft.set({ name: '', ...this.me()?.profile });
    this.asking.set(null);
    this.editing.set(true);
  }

  /** Signs in first if need be, then takes the Shift, asking a first-timer for their details. */
  async signUp(shift: Shift) {
    this.error.set('');
    if (!this.auth.email()) {
      try {
        if (!(await this.auth.login())) return;
      } catch (error) {
        console.error('Sign-in failed', error);
        this.error.set("Couldn't sign you in. Check your connection and try again.");
        return;
      }
    }
    await this.load();
    const me = this.me();
    if (!me) return;
    if (me.shifts.includes(shift.$key)) return;
    if (!me.profile) {
      this.draft.set({ name: this.auth.name() ?? '' });
      this.editing.set(false);
      this.asking.set(shift.$key);
      return;
    }
    await this.send('POST', `/api/volunteer/shifts/${shift.$key}`);
  }

  /** The details form: a first Sign-up's, or changes to them. */
  async saveDetails() {
    const shiftKey = this.asking();
    const saved = shiftKey
      ? await this.send('POST', `/api/volunteer/shifts/${shiftKey}`, this.draft())
      : await this.send('PUT', '/api/volunteer/me', this.draft());
    if (saved) {
      this.asking.set(null);
      this.editing.set(false);
    }
  }

  async cancel(shift: Shift) {
    if (await this.send('DELETE', `/api/volunteer/shifts/${shift.$key}`)) {
      this.cancelling.set(null);
    }
  }

  /** Reads the fill counts, and the signed-in Volunteer's own Shifts. */
  private async load() {
    try {
      const token = this.auth.email() ? await this.auth.idToken() : undefined;
      const response = await fetch('/api/volunteer', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? `Loading failed (${response.status})`);
      this.state.set(result);
    } catch (error) {
      console.error('Unable to load volunteer shifts', error);
      this.error.set("Couldn't load how full the shifts are. Reload the page to try again.");
    }
  }

  /** Sends a change to the server; true once it's saved. */
  private async send(method: string, url: string, body?: VolunteerDetails): Promise<boolean> {
    this.busy.set(true);
    this.error.set('');
    try {
      const token = await this.auth.idToken();
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        // Someone else may have taken the last place, so show the latest counts.
        if (response.status === 409) void this.load();
        throw new Error(result.error ?? `That didn't work (${response.status})`);
      }
      this.state.set(result);
      return true;
    } catch (error) {
      this.error.set(error.message);
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
