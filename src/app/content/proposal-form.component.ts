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
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { environment } from '../../environments/environment';
import { AuthService } from '../realtime-data/auth.service';
import { cfpCountdown, cfpState } from '../shared/cfp-deadline';
import { DataService } from '../shared/data.service';
import {
  checkSubmission,
  formatLabel,
  coSpeakersOf,
  type CoSpeaker,
  MAX_CO_SPEAKERS,
  MAX_PROPOSALS,
  type OwnProposal,
  PUBLIC_STATUS,
  PROPOSAL_FORMATS,
  PROPOSAL_LIMITS,
  ProposalDetails,
  ProposalState,
  SubmitterDetails,
} from '../shared/proposals';
import { formChanged, UnsavedChangesForm, warnOnPageUnload } from '../shared/unsaved-changes';

type Draft = SubmitterDetails & ProposalDetails;

const EMPTY: Draft = {
  name: '',
  bio: '',
  linkedin: '',
  location: '',
  title: '',
  abstract: '',
  format: 'talk',
};
const NO_ONE: CoSpeaker = { name: '', email: '', bio: '' };

/**
 * /speaker-cfp/submit: where people submit sessions to the call for speakers. It takes a Google
 * sign-in, so they can come back to change or withdraw what they sent until submissions close, and
 * still see it afterwards. The server checks and saves everything (see proposal-routes.ts).
 */
@Component({
  template: `
    <section class="submit">
      <h2>Submit a session</h2>
      @if (cfp() === 'open') {
        <p>
          Tell us about the session you'd like to give at DevFestMN {{ year }}. You can change it
          until submissions close on
          <strong>{{ ds.cfpCloses() | date: 'MMMM d' }} at 11:59pm Central</strong
          >{{ countdown() ? ' (' + countdown() + ')' : '' }}. What we're looking for is on the
          <a routerLink="/speaker-cfp">call for speakers page</a>.
        </p>
      } @else if (cfp() === 'closed') {
        <p>
          The call for speakers closed on {{ ds.cfpCloses() | date: 'MMMM d' }}. If you submitted a
          session, sign in to see it. Questions? Email
          <a [href]="'mailto:' + contactEmail">{{ contactEmail }}</a>.
        </p>
      } @else {
        <p>The call for speakers isn't open yet. Check back soon!</p>
      }

      @if (auth.email(); as email) {
        <p class="who muted">
          Signed in as {{ email }}.
          <button type="button" class="link" [disabled]="busy()" (click)="signOut()">
            Sign out
          </button>
        </p>
      } @else if (cfp() !== 'unannounced') {
        <div class="card">
          <p>
            Sign in with Google first, so you can come back to your submission. We'll contact you at
            that account's email address.
          </p>
          <button type="button" [disabled]="auth.signInStep() === 'loading'" (click)="signIn()">
            {{ auth.signInStep() === 'confirm' ? 'Continue with Google' : 'Sign in with Google' }}
          </button>
          @if (auth.signInStep() === 'confirm') {
            <p role="status">Your browser blocked the sign-in window. Tap the button again.</p>
          }
        </div>
      }

      @if (message(); as message) {
        <p class="saved" role="status">{{ message }}</p>
      }
      @if (loadError(); as error) {
        <p class="error" role="alert">
          {{ error }}
          <button type="button" class="link" (click)="load()">Try again</button>
        </p>
      } @else if (auth.email() && !state()) {
        <p role="status">Loading your submissions…</p>
      }

      @if (state(); as state) {
        @if (state.proposals.length) {
          <div class="card">
            <h3>Your submissions</h3>
            <ul class="proposals">
              @for (proposal of state.proposals; track proposal.$key) {
                <li>
                  <div class="what">
                    <strong>{{ proposal.title }}</strong>
                    <span class="muted">
                      {{ formatLabel(proposal.format) }} · Submitted
                      {{ proposal.submittedAt | date: 'MMMM d' }}
                    </span>
                    @if (proposal.status !== 'submitted') {
                      <span
                        ><strong>{{ statuses[proposal.status] }}.</strong>
                        @if (proposal.status === 'accepted') {
                          Use the link in our email to confirm and fill in your speaker profile.
                        }
                      </span>
                    }
                  </div>
                  @if (proposal.status === 'submitted' || proposal.status === 'waitlisted') {
                    <div class="actions">
                      @if (withdrawing() === proposal.$key) {
                        <button
                          type="button"
                          class="warn"
                          [disabled]="busy()"
                          (click)="withdraw(proposal)"
                        >
                          Yes, withdraw
                        </button>
                        <button type="button" class="link" (click)="withdrawing.set(null)">
                          Keep it
                        </button>
                      } @else if (editing() === proposal.$key) {
                        <span class="muted">Editing below</span>
                      } @else {
                        @if (cfp() === 'open' && proposal.status === 'submitted') {
                          <button
                            type="button"
                            class="link"
                            [disabled]="busy() || editing() !== null"
                            (click)="edit(proposal)"
                          >
                            Edit
                          </button>
                        }
                        <button
                          type="button"
                          class="link"
                          [disabled]="busy() || editing() !== null"
                          (click)="withdrawing.set(proposal.$key)"
                        >
                          Withdraw
                        </button>
                      }
                    </div>
                  }
                  @if (cfp() !== 'open' || proposal.status !== 'submitted') {
                    <p class="abstract">{{ proposal.abstract }}</p>
                  }
                </li>
              }
            </ul>
            @if (cfp() === 'open' && editing() === null && state.proposals.length < max) {
              <button type="button" [disabled]="busy()" (click)="startNew()">
                Submit another session
              </button>
            }
          </div>
        } @else if (cfp() === 'closed') {
          <p>You haven't submitted any sessions with this account.</p>
        }

        @if (cfp() === 'open' && editing() !== null) {
          <form class="card" novalidate (submit)="$event.preventDefault(); save()">
            <h3>{{ editing() === 'new' ? 'Your session' : 'Edit your session' }}</h3>
            <label>
              Title
              <input
                name="title"
                required
                [maxLength]="limits.title"
                [value]="draft().title"
                (input)="set('title', $event)"
              />
            </label>
            <label>
              Abstract
              <span class="muted hint">
                What it's about, why it matters, and what people will learn. 200–300 words is about
                right. If it's accepted, this is the description on the site.
              </span>
              <textarea
                name="abstract"
                rows="10"
                required
                [maxLength]="limits.abstract"
                [value]="draft().abstract"
                (input)="set('abstract', $event)"
              ></textarea>
            </label>
            <label>
              Session length
              <select name="format" (change)="set('format', $event)">
                @for (format of formats; track format.value) {
                  <option [value]="format.value" [selected]="format.value === draft().format">
                    {{ format.label }}
                  </option>
                }
              </select>
            </label>
            <label>
              Notes for the organizers <span class="muted">(optional, never published)</span>
              <span class="muted hint"> What you'd need, or anything else we should know. </span>
              <textarea
                name="notes"
                rows="4"
                [maxLength]="limits.notes"
                [value]="draft().notes ?? ''"
                (input)="set('notes', $event)"
              ></textarea>
            </label>

            <h3>Co-speakers</h3>
            <p class="muted">
              Anyone giving this session with you. If it's accepted, we'll email them their own link
              to confirm and fill in their profile, so check with them first.
            </p>
            @for (person of draft().coSpeakers ?? []; track $index) {
              <fieldset>
                <legend>Co-speaker {{ $index + 1 }}</legend>
                <label>
                  Name
                  <input
                    [name]="'co-name-' + $index"
                    autocomplete="off"
                    [maxLength]="limits.name"
                    [value]="person.name"
                    (input)="setCoSpeaker($index, 'name', $event)"
                  />
                </label>
                <label>
                  Email
                  <input
                    [name]="'co-email-' + $index"
                    type="email"
                    autocomplete="off"
                    maxlength="254"
                    [value]="person.email"
                    (input)="setCoSpeaker($index, 'email', $event)"
                  />
                </label>
                <label>
                  Bio <span class="muted">(optional)</span>
                  <textarea
                    [name]="'co-bio-' + $index"
                    rows="3"
                    [maxLength]="limits.bio"
                    [value]="person.bio ?? ''"
                    (input)="setCoSpeaker($index, 'bio', $event)"
                  ></textarea>
                </label>
                <button type="button" class="link" (click)="removeCoSpeaker($index)">Remove</button>
              </fieldset>
            }
            @if ((draft().coSpeakers ?? []).length < maxCoSpeakers) {
              <button type="button" class="link" (click)="addCoSpeaker()">Add a co-speaker</button>
            }

            <h3>About you</h3>
            @if (state.proposals.length) {
              <p class="muted">
                Shared by all your submissions, so changing it here changes it for each.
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
                (input)="set('name', $event)"
              />
            </label>
            <label>
              Bio
              <span class="muted hint"
                >A few sentences. It's fine if this would be your first talk.</span
              >
              <textarea
                name="bio"
                rows="5"
                required
                [maxLength]="limits.bio"
                [value]="draft().bio"
                (input)="set('bio', $event)"
              ></textarea>
            </label>
            <label>
              LinkedIn
              <span class="muted hint">
                So we know who you are. Not on LinkedIn? Link another profile that shows it.
              </span>
              <input
                name="linkedin"
                type="url"
                required
                placeholder="https://www.linkedin.com/in/…"
                [maxLength]="limits.linkedin"
                [value]="draft().linkedin ?? ''"
                (input)="set('linkedin', $event)"
              />
            </label>
            <label>
              Location <span class="muted">(never published)</span>
              <span class="muted hint">
                City, and state or country. You can submit from anywhere in the world.
              </span>
              <input
                name="location"
                required
                placeholder="Minneapolis, MN, or Toronto, Canada"
                [maxLength]="limits.location"
                [value]="draft().location"
                (input)="set('location', $event)"
              />
            </label>
            <label>
              Speaking and other relevant work
              <span class="muted">(optional, never published)</span>
              <span class="muted hint">
                Links to recordings, slides, past sessions, articles, or code, one per line.
              </span>
              <textarea
                name="work"
                rows="4"
                placeholder="https://"
                [maxLength]="limits.work"
                [value]="draft().work ?? ''"
                (input)="set('work', $event)"
              ></textarea>
            </label>
            <label>
              Company <span class="muted">(optional)</span>
              <input
                name="company"
                autocomplete="organization"
                [maxLength]="limits.company"
                [value]="draft().company ?? ''"
                (input)="set('company', $event)"
              />
            </label>
            <label>
              Website <span class="muted">(optional)</span>
              <input
                name="website"
                type="url"
                placeholder="https://"
                [maxLength]="limits.website"
                [value]="draft().website ?? ''"
                (input)="set('website', $event)"
              />
            </label>
            @if (error(); as error) {
              <p class="error" role="alert">{{ error }}</p>
            }
            <div class="actions">
              <button type="submit" [disabled]="busy()">
                @if (busy()) {
                  Saving…
                } @else {
                  {{ editing() === 'new' ? 'Submit session' : 'Save changes' }}
                }
              </button>
              @if (state.proposals.length) {
                <button type="button" class="link" [disabled]="busy()" (click)="editing.set(null)">
                  Never mind
                </button>
              }
            </div>
          </form>
        } @else if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
      }
    </section>
  `,
  styles: `
    .submit {
      max-width: 760px;
      margin: 0 auto;
      text-align: left;
    }
    .submit p {
      margin: 0 0 16px;
      width: auto;
    }
    .card {
      margin: 16px 0;
      padding: 16px 20px;
      border: 1px solid var(--color-border);
      border-radius: 8px;
      background: var(--color-bg);
    }
    h3 {
      margin: 0 0 12px;
    }
    form h3:not(:first-child) {
      margin-top: 28px;
    }
    .proposals {
      list-style: none;
      margin: 0 0 12px;
      padding: 0;
    }
    .proposals li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 4px 16px;
      margin: 0;
      padding: 10px 0;
      border-top: 1px solid var(--color-border);
    }
    .proposals li:first-child {
      border-top: none;
    }
    .what {
      display: flex;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .abstract {
      flex-basis: 100%;
      white-space: pre-line;
      overflow-wrap: anywhere;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
    }
    button {
      margin: 0;
    }
    button.link {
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
    .muted {
      color: var(--color-text-muted);
    }
    label {
      display: block;
      margin: 0 0 16px;
      font-weight: bold;
    }
    label .muted {
      font-weight: normal;
    }
    .hint {
      display: block;
    }
    fieldset {
      margin: 0 0 16px;
      padding: 12px 16px;
      border: 1px solid var(--color-border);
      border-radius: 8px;
    }
    input,
    select,
    textarea {
      display: block;
      box-sizing: border-box;
      width: 100%;
      margin-top: 4px;
      padding: 8px;
      font: inherit;
      font-weight: normal;
      color: var(--color-text);
      background: var(--color-bg);
      border: 1px solid var(--color-border-soft);
      border-radius: 4px;
    }
    .error {
      color: light-dark(#c62828, #ff8a80);
    }
    .saved {
      color: light-dark(#2e7d32, #7dd99a);
      font-weight: bold;
    }
  `,
  imports: [DatePipe, RouterLink],
})
export class ProposalFormComponent implements UnsavedChangesForm {
  auth = inject(AuthService);
  ds = inject(DataService);
  private injector = inject(Injector);

  readonly year = environment.year;
  readonly contactEmail = environment.contactEmail;
  readonly limits = PROPOSAL_LIMITS;
  readonly formats = PROPOSAL_FORMATS;
  readonly max = MAX_PROPOSALS;
  readonly maxCoSpeakers = MAX_CO_SPEAKERS;
  readonly statuses = PUBLIC_STATUS;
  readonly formatLabel = formatLabel;

  cfp = cfpState();
  countdown = cfpCountdown();

  /** What the signed-in person has submitted, from the server; null until it's loaded. */
  state = signal<ProposalState | null>(null);
  loadError = signal('');
  error = signal('');
  message = signal('');
  busy = signal(false);
  /** What the form is for: a new Proposal, one already submitted (its key), or nothing. */
  editing = signal<string | null>(null);
  /** The Proposal whose Withdraw is waiting to be confirmed. */
  withdrawing = signal<string | null>(null);

  /** What the form opened with, to tell whether there's anything to lose. */
  private original = signal<Draft>(EMPTY);
  draft = signal<Draft>(EMPTY);

  private signedInAs = computed(() => this.auth.email());

  constructor() {
    warnOnPageUnload(this);
    afterNextRender(() => {
      // So the sign-in window opens straight from the tap, and isn't blocked.
      this.auth.preload();
      // Again whenever someone signs in or out.
      effect(
        () => {
          this.signedInAs();
          untracked(() => {
            this.state.set(null);
            this.editing.set(null);
            void this.load();
          });
        },
        { injector: this.injector },
      );
    });
  }

  hasUnsavedChanges() {
    return this.editing() !== null && formChanged(this.original(), this.draft());
  }

  set(field: keyof Draft, event: Event) {
    const value = (event.target as HTMLInputElement).value;
    this.draft.update((draft) => ({ ...draft, [field]: value }));
  }

  addCoSpeaker() {
    this.setCoSpeakers([...(this.draft().coSpeakers ?? []), NO_ONE]);
  }

  removeCoSpeaker(index: number) {
    this.setCoSpeakers(this.draft().coSpeakers.filter((_, i) => i !== index));
  }

  setCoSpeaker(index: number, field: keyof CoSpeaker, event: Event) {
    const { value } = event.target as HTMLInputElement;
    this.setCoSpeakers(
      this.draft().coSpeakers.map((person, i) =>
        i === index ? { ...person, [field]: value } : person,
      ),
    );
  }

  private setCoSpeakers(coSpeakers: CoSpeaker[]) {
    this.draft.update((draft) => ({ ...draft, coSpeakers }));
  }

  startNew() {
    this.open('new', {
      ...EMPTY,
      name: this.auth.name() ?? '',
      ...this.state()?.submitter,
    });
  }

  edit(proposal: OwnProposal) {
    const { title, abstract, format, notes } = proposal;
    this.open(proposal.$key, {
      ...EMPTY,
      ...this.state()?.submitter,
      title,
      abstract,
      format,
      notes,
      coSpeakers: coSpeakersOf(proposal),
    });
  }

  private open(what: string, draft: Draft) {
    this.original.set(draft);
    this.draft.set(draft);
    this.error.set('');
    this.message.set('');
    this.withdrawing.set(null);
    this.editing.set(what);
  }

  async signIn() {
    this.loadError.set('');
    try {
      await this.auth.login();
    } catch (error) {
      console.error('Sign-in failed', error);
      this.loadError.set("Couldn't sign you in. Check your connection and try again.");
    }
  }

  async signOut() {
    if (this.hasUnsavedChanges() && !confirm("Sign out? What you've written will be lost.")) return;
    this.message.set('');
    await this.auth.logout();
  }

  async save() {
    if (this.busy()) return;
    const checked = checkSubmission(this.draft(), this.auth.email());
    if ('error' in checked) {
      this.error.set(checked.error);
      return;
    }
    const isNew = this.editing() === 'new';
    const saved = isNew
      ? await this.send('POST', '/api/proposals', this.draft())
      : await this.send('PUT', `/api/proposals/${this.editing()}`, this.draft());
    if (saved) {
      this.editing.set(null);
      this.message.set(
        isNew
          ? `Thanks! We have your session, and we'll email you at ${this.state()?.email}.`
          : 'Your changes are saved.',
      );
    }
  }

  async withdraw(proposal: OwnProposal) {
    if (await this.send('DELETE', `/api/proposals/${proposal.$key}`)) {
      this.withdrawing.set(null);
      this.message.set(`"${proposal.title}" is withdrawn.`);
    }
  }

  /** Reads what the signed-in person has submitted, and opens the form if that's nothing. */
  async load() {
    const email = this.signedInAs();
    this.loadError.set('');
    if (!email) return;
    try {
      const response = await fetch('/api/proposals', {
        headers: { Authorization: `Bearer ${await this.auth.idToken()}` },
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? `Loading failed (${response.status})`);
      // Someone else may have signed in meanwhile.
      if (email !== this.signedInAs()) return;
      this.state.set(result);
      if (!result.proposals.length && this.cfp() === 'open') this.startNew();
    } catch (error) {
      console.error('Unable to load submissions', error);
      if (email === this.signedInAs()) this.loadError.set("Couldn't load your submissions.");
    }
  }

  /** Sends a change to the server; true once it's saved. What's in the form stays if it fails. */
  private async send(method: string, url: string, body?: Draft): Promise<boolean> {
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    try {
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${await this.auth.idToken()}`,
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? `That didn't work (${response.status})`);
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
