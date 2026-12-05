import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { environment } from '../../environments/environment';
import { DataService, Session } from '../shared/data.service';
import { tickingClock } from '../shared/server-clock';
import { formChanged } from '../shared/unsaved-changes';
import { isSessionTitleLocked, SESSION_LIMITS } from './speaker-session-edit';

/**
 * An invited speaker's sessions on their edit page. They can change each session's title and
 * description (titles lock 1 day after the talk concludes); when and where it is, its track and
 * who's presenting are shown but stay with the organizers. Saves go through the server, which
 * checks the invite and lock window (see /api/speaker-edit in server.ts).
 */
@Component({
  selector: 'app-speaker-sessions',
  template: `
    @for (session of sessions(); track session.$key) {
      <form class="session" (ngSubmit)="save(session)">
        <label
          >Session title
          <input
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
          >Description (Markdown)
          <textarea
            [name]="'description-' + session.$key"
            [(ngModel)]="session.description"
            rows="8"
            [maxlength]="limits.description"
          ></textarea>
        </label>
        <dl>
          @if (session.track && session.track !== 'all') {
            <dt>Track</dt>
            <dd>{{ session.track }}</dd>
          }
          <dt>When and where</dt>
          <dd>
            @if (ds.showSchedule() && session.startTime) {
              {{ ds.customDateFormatter(session.startTime) }}, {{ eventDate
              }}{{ session.room ? ' in ' + session.room : '' }}
            } @else {
              We'll let you know once the schedule is published.
            }
          </dd>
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
    .session {
      padding: 16px 0;
    }
    .session + .session {
      border-top: 1px solid var(--color-border-soft);
    }
    label {
      display: block;
      margin: 16px 0;
    }
    input,
    textarea {
      display: block;
      width: 100%;
      box-sizing: border-box;
      font: inherit;
      padding: 6px;
    }
    input:disabled,
    textarea:disabled {
      opacity: 0.7;
      cursor: not-allowed;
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

  readonly limits = SESSION_LIMITS;
  readonly eventDate = environment.eventDateDisplay;

  saving = signal<string | undefined>(undefined);
  status = signal<Record<string, string>>({});

  /** Copies, so form edits don't leak into the shared live data before saving. */
  sessions = computed<Session[]>(() => this.originals().map((session) => ({ ...session })));

  private originals = computed(() => this.ds.sessionsFor(this.speakerKey(), { unpublished: true }));

  /** True starting 1 day after the session concludes, when the speaker can no longer change its title. */
  titleLocked(session: Session): boolean {
    return isSessionTitleLocked(session, this.ds.schedule(), this.now());
  }

  hasUnsavedChanges() {
    const originals = this.originals();
    return this.sessions().some((session, index) => {
      const original = originals[index];
      if (!this.titleLocked(session)) return formChanged(original, session);
      return formChanged({ ...original, title: undefined }, { ...session, title: undefined });
    });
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
    const payload = locked
      ? { description: session.description }
      : { title: session.title, description: session.description };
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
      this.setStatus(session, 'Saved. Thanks!');
      // The server made the change; the edit log entry comes from here, where it's known who's
      // signed in. Trimmed like the server trims them, so stray spaces aren't logged as a change.
      void this.ds.recordEdit(
        'schedule',
        session.$key,
        'update',
        before,
        {
          ...(locked ? {} : { title: session.title?.trim() }),
          description: session.description?.trim(),
        },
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
