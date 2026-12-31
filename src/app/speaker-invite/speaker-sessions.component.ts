import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { DataService, Session } from '../shared/data.service';
import { formatMinnesotaTime, sessionEnd } from '../shared/event-data';
import { tickingClock } from '../shared/server-clock';
import { MAX_SLIDES_URL, slidesUrl } from '../shared/slides';
import { formChanged, mergeDraftList } from '../shared/unsaved-changes';
import { isSessionTitleLocked, SESSION_LIMITS } from './speaker-session-edit';
import { ConfirmationState, SessionChecklist, SpeakerChecklist } from './speaker-checklist';
import { eventDateDisplay } from '../shared/event-date';

/**
 * An invited speaker's sessions on their edit page. They can change each session's title,
 * description and slides link (the title and slides link lock 1 day after the talk concludes), and
 * confirm its time slot once the schedule is out; when and where it is, its track and who's
 * presenting are shown but stay with the organizers. Saves and confirmations go through the server,
 * which checks the invite and lock window (see /api/speaker-edit in server.ts).
 */
@Component({
  selector: 'app-speaker-sessions',
  template: `
    @for (session of sessions(); track session.$key) {
      <form class="session card" (ngSubmit)="save(session)">
        @if (sessions().length > 1) {
          <h3>{{ session.title || 'Untitled talk' }}</h3>
        }
        <label
          >Title
          <input
            [id]="'field-title-' + session.$key"
            [name]="'title-' + session.$key"
            [(ngModel)]="session.title"
            [required]="!titleLocked(session)"
            [disabled]="titleLocked(session)"
            [maxlength]="limits.title"
        /></label>
        @if (titleLocked(session)) {
          <p class="muted field-note">
            This session's title is locked now that your talk has concluded. To change it, email
            <a href="mailto:info@devfest.mn">info&#64;devfest.mn</a>.
          </p>
        }
        <label
          >Description
          <span class="label-note"
            >What attendees will learn, in a paragraph or two. Markdown is fine.</span
          >
          <textarea
            [id]="'field-description-' + session.$key"
            [name]="'description-' + session.$key"
            [(ngModel)]="session.description"
            rows="8"
            [maxlength]="limits.description"
          ></textarea>
        </label>
        <label
          >Slides link
          <input
            type="url"
            [id]="'field-slides-' + session.$key"
            [name]="'slides-' + session.$key"
            [(ngModel)]="session.slidesUrl"
            [disabled]="titleLocked(session)"
            [maxlength]="maxSlidesUrl"
            placeholder="https://"
        /></label>
        <p class="muted field-note">
          @if (titleLocked(session)) {
            The slides link is locked now that your talk has concluded. To change it, email
            <a href="mailto:info@devfest.mn">info&#64;devfest.mn</a>.
          } @else {
            A link to your slides, such as Google Slides, Speaker Deck or a PDF, shown on your
            session's page. You can add or change it until a day after your talk.
          }
        </p>
        @if (checklistFor(session); as group) {
          @if (group.confirmationDue) {
            <div
              class="slot"
              [class.confirmed]="group.confirmation === 'confirmed'"
              [class.changed]="group.confirmation === 'changed'"
              [id]="'field-time-' + session.$key"
              tabindex="-1"
            >
              <p class="slot-label">Your time slot</p>
              <p class="slot-when">{{ slotText(session) }}</p>
              @switch (group.confirmation) {
                @case ('confirmed') {
                  <p class="slot-status">
                    <strong>Confirmed.</strong> Thanks! If your time changes, this page will ask you
                    to confirm again.
                  </p>
                }
                @default {
                  @if (group.confirmation === 'changed') {
                    <p class="slot-status">
                      <strong>Your time changed.</strong> Please confirm the new time.
                    </p>
                  }
                  <p>
                    I'll be in {{ session.room }} 10 minutes early to set up, and I'll finish by
                    {{ endText(session) }}.
                  </p>
                  <button
                    type="button"
                    class="confirm"
                    [disabled]="confirming() === session.$key"
                    (click)="confirm(session)"
                  >
                    Confirm my time slot
                  </button>
                }
              }
              @if (confirmStatus()[session.$key]; as message) {
                <p role="status" class="slot-message">{{ message }}</p>
              }
              @for (other of group.coPresenters; track other.key) {
                <p class="co">{{ other.name }}: {{ coStatus[other.state] }}</p>
              }
            </div>
          }
        }
        <dl>
          @if (session.track && session.track !== 'all') {
            <dt>Track</dt>
            <dd>{{ session.track }}</dd>
          }
          @if (!checklistFor(session)?.confirmationDue) {
            <dt>When and where</dt>
            <dd>
              @if (ds.showSchedule() && session.startTime) {
                {{ ds.customDateFormatter(session.startTime) }}, {{ eventDate()
                }}{{ session.room ? ' in ' + session.room : '' }}
              } @else {
                We'll let you know once the schedule is published.
              }
            </dd>
          }
          <dt>On the site</dt>
          <dd>
            {{ session.published ? 'Yes' : "Not yet. We'll publish it once we've reviewed it." }}
          </dd>
          @if (coSpeakers(session); as others) {
            <dt>Presenting with</dt>
            <dd>{{ others }}</dd>
          }
        </dl>
        <p class="muted">
          To change the time, room or who's presenting, email
          <a href="mailto:info@devfest.mn">info&#64;devfest.mn</a>.
        </p>
        <button type="submit" [disabled]="saving() === session.$key">Save session</button>
        @if (status()[session.$key]; as status) {
          <span role="status">{{ status }}</span>
        }
      </form>
    } @empty {
      <p>
        Once we've added your session to the schedule, you can edit its title and description here.
      </p>
    }
  `,
  styles: `
    .card {
      padding: 4px 20px 20px;
      margin: 16px 0;
      border: 1px solid var(--color-border-soft);
      border-radius: 12px;
    }
    h3 {
      margin: 16px 0 0;
      font-size: 18px;
    }
    .slot {
      margin: 8px 0 16px;
      padding: 16px;
      border-radius: 10px;
      border-left: 4px solid #0066cc;
      background: var(--color-surface);
    }
    .slot:focus-visible {
      outline: 2px solid #0066cc;
      outline-offset: 2px;
    }
    .slot.confirmed {
      border-left-color: #188038;
    }
    .slot.changed {
      border-left-color: #b06000;
    }
    .slot p {
      margin: 0 0 8px;
    }
    .slot-label {
      font-size: 13px;
      font-weight: bold;
      letter-spacing: 0.8px;
      text-transform: uppercase;
      color: var(--color-text-muted);
    }
    .slot-when {
      font-family: 'Montserrat', sans-serif;
      font-size: 18px;
      font-weight: bold;
    }
    .slot .confirm {
      margin: 4px 0 0;
      min-height: 44px;
      padding: 10px 20px;
      font-size: 16px;
    }
    .co,
    .slot-message {
      font-size: 14px;
      color: var(--color-text-muted);
    }
    .slot .co {
      margin: 8px 0 0;
    }
    label {
      display: block;
      margin: 16px 0;
    }
    label {
      font-weight: bold;
    }
    input,
    textarea {
      display: block;
      width: 100%;
      min-height: 44px;
      box-sizing: border-box;
      margin-top: 4px;
      padding: 10px 12px;
      border: 1px solid var(--color-border-soft);
      border-radius: 6px;
      background: var(--color-bg);
      color: var(--color-text);
      font: inherit;
      font-weight: normal;
    }
    input:focus-visible,
    textarea:focus-visible {
      outline: 2px solid var(--color-heading);
      outline-offset: 1px;
    }
    button[type='submit'] {
      min-height: 44px;
      padding: 10px 20px;
      font-size: 16px;
    }
    input:disabled,
    textarea:disabled {
      opacity: 0.7;
      cursor: not-allowed;
    }
    .label-note {
      display: block;
      font-weight: normal;
      font-size: 14px;
      color: var(--color-text-muted);
    }
    .field-note {
      margin: -8px 0 16px;
      font-size: 0.9em;
    }
    dt {
      font-weight: bold;
    }
    dd {
      margin: 0 0 8px;
    }
    .muted {
      color: var(--color-text-muted);
    }
  `,
  imports: [FormsModule],
})
export class SpeakerSessionsComponent {
  ds = inject(DataService);
  private now = tickingClock();
  readonly speakerKey = input.required<string>();
  readonly token = input.required<string>();
  /** The speaker's checklist, for each session's time confirmation. */
  readonly checklist = input<SpeakerChecklist>();

  readonly limits = SESSION_LIMITS;
  readonly eventDate = eventDateDisplay;
  readonly maxSlidesUrl = MAX_SLIDES_URL;

  saving = signal<string | undefined>(undefined);
  status = signal<Record<string, string>>({});
  confirming = signal<string | undefined>(undefined);
  confirmStatus = signal<Record<string, string>>({});

  readonly coStatus: Record<ConfirmationState, string> = {
    confirmed: 'confirmed',
    changed: 'needs to confirm the new time',
    missing: "hasn't confirmed yet",
  };

  private originals = computed(() => this.ds.sessionsFor(this.speakerKey(), { unpublished: true }));

  /**
   * Working copies for the forms. Preserves unsaved edits on every session when live RTDB updates
   * arrive (for example, saving one session won't wipe unsaved edits in another session).
   */
  sessions = linkedSignal<Session[], Session[]>({
    source: this.originals,
    computation: (next, previous) => mergeDraftList(previous?.source, previous?.value, next),
  });

  /** True starting 1 day after the session concludes, when the speaker can no longer change its title. */
  titleLocked(session: Session): boolean {
    return isSessionTitleLocked(session, this.ds.allSessions(), this.now());
  }

  hasUnsavedChanges() {
    return this.sessions().some((session) => this.sessionChanged(session));
  }

  private original(session: Session) {
    return this.originals().find((original) => original.$key === session.$key);
  }

  private sessionChanged(session: Session) {
    const original = this.original(session);
    if (!this.titleLocked(session)) return formChanged(original, session);
    const unlocked = { title: undefined, slidesUrl: undefined };
    return formChanged({ ...original, ...unlocked }, { ...session, ...unlocked });
  }

  /** Checklist item ids whose fields have changes that aren't saved yet. */
  unsavedItemIds(): string[] {
    const ids: string[] = [];
    for (const session of this.sessions()) {
      const original = this.original(session) ?? {};
      const changed = (field: keyof Session) =>
        formChanged({ [field]: original[field] }, { [field]: session[field] });
      const locked = this.titleLocked(session);
      if (!locked && changed('title')) ids.push(`title-${session.$key}`);
      if (changed('description')) ids.push(`description-${session.$key}`);
      if (!locked && changed('slidesUrl')) ids.push(`slides-${session.$key}`);
    }
    return ids;
  }

  /** Checklist item ids for title and slides links that are locked now the talk is over. */
  lockedItemIds(): string[] {
    return this.sessions()
      .filter((session) => this.titleLocked(session))
      .flatMap((session) => [`title-${session.$key}`, `slides-${session.$key}`]);
  }

  /** Saves every session with unsaved changes. */
  async saveAll() {
    for (const session of this.sessions().filter((item) => this.sessionChanged(item))) {
      await this.save(session);
    }
  }

  checklistFor(session: Session): SessionChecklist | undefined {
    return this.checklist()?.sessions.find((group) => group.session.$key === session.$key);
  }

  /** The saved session, whose time and room are what a confirmation is for. */
  private saved(session: Session) {
    return this.original(session) ?? session;
  }

  private end(session: Session) {
    const saved = this.saved(session);
    return sessionEnd(saved, this.ds.publishedSchedule(), this.ds.travelMinutes());
  }

  /** e.g. "Saturday, December 5th · 10 AM–10:50 AM · Room A". */
  slotText(session: Session) {
    const saved = this.saved(session);
    const end = this.end(session);
    const time = formatMinnesotaTime(saved.startTime) + (end ? `–${formatMinnesotaTime(end)}` : '');
    return `${this.eventDate()} · ${time} · ${saved.room}`;
  }

  endText(session: Session) {
    const end = this.end(session);
    return end ? formatMinnesotaTime(end) : 'the end of my slot';
  }

  async confirm(session: Session) {
    const saved = this.saved(session);
    this.confirming.set(session.$key);
    this.confirmStatus.update((status) => ({ ...status, [session.$key]: '' }));
    try {
      const response = await fetch(
        `/api/speaker-edit/${this.token()}/sessions/${encodeURIComponent(session.$key)}/confirm-time`,
        { method: 'POST' },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error ?? `Confirming failed (${response.status})`);
      }
      void this.ds.recordTimeConfirmation(saved, this.speakerKey());
    } catch (err) {
      console.error('Unable to confirm time', err);
      this.confirmStatus.update((status) => ({
        ...status,
        [session.$key]: `Sorry, confirming failed: ${err.message}`,
      }));
    } finally {
      this.confirming.set(undefined);
    }
  }

  /** The other speakers' names, if the session has any. */
  coSpeakers(session: Session) {
    return Object.values(session.speakers ?? {})
      .filter((key) => key !== this.speakerKey())
      .map((key) => this.ds.speaker(key)?.name)
      .filter(Boolean)
      .join(', ');
  }

  async save(session: Session) {
    this.saving.set(session.$key);
    this.setStatus(session, '');
    const before = this.originals().find((original) => original.$key === session.$key);
    const locked = this.titleLocked(session);
    const description = session.description?.trim() || undefined;
    // The slides link is only sent while it's unlocked, so the server leaves it alone after.
    const checked = locked ? undefined : slidesUrl(session.slidesUrl);
    if (checked && 'error' in checked) {
      this.setStatus(session, checked.error);
      this.saving.set(undefined);
      return;
    }
    const slides = checked as { url: string | null } | undefined;
    const payload: Partial<Session> = locked
      ? { description }
      : { title: session.title?.trim() ?? '', description };
    // null, not undefined, so JSON still sends a cleared link.
    if (slides) payload.slidesUrl = slides.url;
    try {
      const response = await fetch(
        `/api/speaker-edit/${this.token()}/sessions/${encodeURIComponent(session.$key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error ?? `Saving failed (${response.status})`);
      }
      // Sync trimmed values onto the working copy so it matches the saved record when RTDB echoes.
      Object.assign(session, payload);
      if (slides) session.slidesUrl = slides.url ?? undefined;
      // The save is done either way; this only brings the page in step with it.
      await this.ds.loadSpeakerLink(this.token()).catch(() => {});
      this.setStatus(session, 'Saved. Thanks!');
      // The server made the change; the edit log entry comes from here, where it's known who's
      // signed in. Trimmed like the server trims them, so stray spaces aren't logged as a change.
      void this.ds.recordEdit(
        'schedule',
        session.$key,
        'update',
        before,
        payload,
        this.speakerKey(),
      );
    } catch (err) {
      console.error('Unable to save session', err);
      this.setStatus(session, `Sorry, saving failed: ${err.message}`);
    } finally {
      this.saving.set(undefined);
    }
  }

  private setStatus(session: Session, message: string) {
    this.status.update((status) => ({ ...status, [session.$key]: message }));
  }
}
