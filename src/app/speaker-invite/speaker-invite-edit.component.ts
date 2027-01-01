import {
  Component,
  computed,
  DestroyRef,
  inject,
  linkedSignal,
  PLATFORM_ID,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { signInAnonymously } from 'firebase/auth';
import { get, set } from 'firebase/database';

import { environment } from '../../environments/environment';
import { DataService, Session, Speaker, SpeakerInvite } from '../shared/data.service';
import { AuthService } from '../realtime-data/auth.service';
import { SpeakerKitComponent } from './speaker-kit.component';
import { SpeakerSessionsComponent } from './speaker-sessions.component';
import { SpeakerChecklistComponent } from './speaker-checklist.component';
import { speakerChecklist } from './speaker-checklist';
import {
  formChanged,
  mergeDraft,
  UnsavedChangesForm,
  warnOnPageUnload,
} from '../shared/unsaved-changes';
import { blueskyHandle, mastodonAddress } from '../shared/speaker-links';
import { tickingClock } from '../shared/server-clock';
import { isSpeakerBioLocked, SPEAKER_EDITABLE, SPEAKER_LIMITS } from './speaker-session-edit';

/**
 * The page behind a speaker's invite link. Anyone with the link can edit that one speaker: the
 * visitor signs in anonymously (unless already signed in), then records a grant at
 * speakerGrants/<uid> so their edits can be logged in editLog. Profile saves, photo uploads, and
 * session edits go through the server, which checks the invite token and locks the speaker's bio
 * and session titles 1 day after the talk concludes.
 */
@Component({
  template: `
    <section class="invite-edit">
      @switch (access.status()) {
        @case ('error') {
          <h1>Link not valid</h1>
          <p>
            This speaker link didn't work. Ask the DevFestMN team for a new one at
            <a href="mailto:info@devfest.mn">info&#64;devfest.mn</a>.
          </p>
        }
        @case ('resolved') {
          @if (speaker(); as speaker) {
            <header class="intro">
              <p class="eyebrow">DevFestMN {{ year }} · Speaker</p>
              <h1>Hi{{ firstName() ? ', ' + firstName() : '' }}!</h1>
              <p class="lede">
                This is your private speaker page. Work through the checklist and we'll take it from
                there. Come back any time to make changes.
              </p>
              <p class="private">
                Anyone with this page's link can edit your profile, so please keep it private.
              </p>
            </header>

            @for (item of responses(); track item.session.$key) {
              <section class="card response" [attr.aria-labelledby]="'answer-' + item.session.$key">
                <h2 [id]="'answer-' + item.session.$key">
                  @switch (item.status) {
                    @case ('waiting') {
                      Will you speak?
                    }
                    @case ('confirmed') {
                      You're speaking!
                    }
                    @case ('declined') {
                      You can't make it
                    }
                  }
                </h2>
                @switch (item.status) {
                  @case ('waiting') {
                    <p>
                      We accepted <strong>{{ item.session.title }}</strong>. Please tell us whether
                      you can give it.
                    </p>
                  }
                  @case ('confirmed') {
                    <p>
                      You confirmed <strong>{{ item.session.title }}</strong>. Thanks!
                    </p>
                  }
                  @case ('declined') {
                    <p>
                      You told us you can't give <strong>{{ item.session.title }}</strong>. If that
                      changes, email <a href="mailto:info@devfest.mn">info&#64;devfest.mn</a>.
                    </p>
                  }
                }
                @if (item.status !== 'declined') {
                  <div class="answers">
                    @if (declining() === item.session.$key) {
                      <p>
                        We'll offer your place to someone else, so you can't undo this here. Are you
                        sure?
                      </p>
                      <button
                        type="button"
                        [disabled]="!!responding()"
                        (click)="respond(item.session, 'declined')"
                      >
                        Yes, I can't make it
                      </button>
                      <button type="button" class="plain" (click)="declining.set('')">
                        Never mind
                      </button>
                    } @else {
                      @if (item.status === 'waiting') {
                        <button
                          type="button"
                          [disabled]="!!responding()"
                          (click)="respond(item.session, 'confirmed')"
                        >
                          Yes, I'll be there
                        </button>
                      }
                      <button
                        type="button"
                        class="plain"
                        [disabled]="!!responding()"
                        (click)="declining.set(item.session.$key)"
                      >
                        I can't make it
                      </button>
                    }
                  </div>
                }
              </section>
            }
            @if (responseError(); as error) {
              <p role="alert">Sorry, that didn't work: {{ error }}</p>
            }

            @if (checklist(); as list) {
              <app-speaker-checklist
                [checklist]="list"
                [unsaved]="unsavedItems()"
                [locked]="lockedItems()"
              />
            }

            <form class="card profile" (ngSubmit)="save(speaker)">
              <h2>Your profile</h2>
              <p class="muted">
                Shown on your speaker page once we publish it.
                @if (!speaker.published) {
                  It isn't public yet.
                }
              </p>
              <div class="photo">
                @if (speaker.imageUrl) {
                  <img class="preview" [src]="speaker.imageUrl" alt="Your headshot" />
                } @else {
                  <div class="preview empty" aria-hidden="true">No photo yet</div>
                }
                <div class="photo-fields">
                  <label
                    >Headshot (PNG, JPEG or WebP, under 5 MB)
                    <input
                      id="field-photo"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      [disabled]="uploading()"
                      (change)="upload(speaker, $event)"
                  /></label>
                  @if (uploadStatus(); as uploadStatus) {
                    <p role="status" class="field-note">{{ uploadStatus }}</p>
                  }
                  <label
                    >Or a photo URL
                    <input
                      name="imageUrl"
                      type="url"
                      [(ngModel)]="speaker.imageUrl"
                      [maxlength]="limits.imageUrl"
                  /></label>
                </div>
              </div>
              <label
                >Name
                <input
                  id="field-name"
                  name="name"
                  [(ngModel)]="speaker.name"
                  required
                  [maxlength]="limits.name"
              /></label>
              <label
                >Company
                <input name="company" [(ngModel)]="speaker.company" [maxlength]="limits.company"
              /></label>
              <label
                >Bio
                <span class="label-note">A short paragraph about you. Markdown is fine.</span>
                <textarea
                  id="field-bio"
                  name="bio"
                  [(ngModel)]="speaker.bio"
                  rows="8"
                  [disabled]="bioLocked()"
                  [maxlength]="limits.bio"
                ></textarea>
              </label>
              @if (bioLocked()) {
                <p class="muted field-note">
                  Your bio is locked now that your talk has concluded. To make a change, email
                  <a href="mailto:info@devfest.mn">info&#64;devfest.mn</a>.
                </p>
              }
              <fieldset class="links">
                <legend>Where people can find you</legend>
                <p class="muted">At least one, please. Add as many as you like.</p>
                <label
                  >Website
                  <input
                    id="field-links"
                    name="website"
                    type="url"
                    [(ngModel)]="speaker.website"
                    [maxlength]="limits.website"
                /></label>
                <label
                  >LinkedIn profile URL
                  <input
                    name="linkedin"
                    type="url"
                    [(ngModel)]="speaker.linkedin"
                    [maxlength]="limits.linkedin"
                /></label>
                <label
                  >X handle
                  <input
                    name="twitter"
                    [(ngModel)]="speaker.twitter"
                    placeholder="without the @"
                    [maxlength]="limits.twitter"
                /></label>
                <label
                  >Bluesky handle
                  <input
                    name="bluesky"
                    [(ngModel)]="speaker.bluesky"
                    placeholder="you.bsky.social"
                    [maxlength]="limits.bluesky"
                /></label>
                <label
                  >Mastodon address
                  <input
                    name="mastodon"
                    [(ngModel)]="speaker.mastodon"
                    placeholder="@you@mastodon.social"
                    [maxlength]="limits.mastodon"
                /></label>
              </fieldset>
              <div class="actions">
                <button type="submit" [disabled]="saving()">Save profile</button>
                @if (status(); as status) {
                  <span role="status">{{ status }}</span>
                }
              </div>
            </form>

            <section class="sessions">
              <h2>{{ sessionCount() === 1 ? 'Your talk' : 'Your talks' }}</h2>
              <app-speaker-sessions
                [speakerKey]="speaker.$key"
                [token]="token()"
                [checklist]="checklist()"
              />
            </section>

            <section class="card kit">
              <h2>Share your session</h2>
              @if (speaker.published) {
                <p>
                  Your page is live. Your followers and colleagues are exactly who DevFestMN is for,
                  so a post from you reaches people we can't. Here's one ready for each network;
                  edit away.
                </p>
                <app-speaker-kit [speaker]="speaker" />
              } @else {
                <p class="muted">
                  Once we publish your profile, your share card, your personal link and a ready-made
                  post for each network will appear here.
                </p>
              }
            </section>

            @if (hasUnsavedChanges()) {
              <div class="unsaved-bar" role="region" aria-label="Unsaved changes">
                <span>You have unsaved changes</span>
                <button type="button" [disabled]="savingAll()" (click)="saveAll()">
                  {{ savingAll() ? 'Saving…' : 'Save' }}
                </button>
              </div>
            }
          } @else {
            <p>Loading your profile...</p>
          }
        }
        @default {
          <p>Loading your profile...</p>
        }
      }
    </section>
  `,
  styles: `
    .invite-edit {
      max-width: 680px;
      margin: 0 auto;
      padding: 16px 16px 48px;
      text-align: left;
    }
    .intro {
      margin: 8px 0 24px;
    }
    .eyebrow {
      margin: 0;
      font-size: 13px;
      font-weight: bold;
      letter-spacing: 0.8px;
      text-transform: uppercase;
      color: var(--color-heading);
    }
    h1 {
      margin: 4px 0 8px;
      font-size: 32px;
    }
    h2 {
      margin: 16px 0 4px;
      font-size: 22px;
      letter-spacing: 0.5px;
      text-transform: none;
      color: var(--color-text);
    }
    .lede {
      font-size: 17px;
      line-height: 1.5;
    }
    .private {
      margin-top: 8px;
      font-size: 14px;
      color: var(--color-text-muted);
    }
    .card {
      padding: 4px 20px 20px;
      margin: 24px 0;
      border: 1px solid var(--color-border-soft);
      border-radius: 12px;
    }
    label {
      display: block;
      margin: 16px 0;
      font-weight: bold;
    }
    .label-note {
      display: block;
      font-weight: normal;
      font-size: 14px;
      color: var(--color-text-muted);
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
    input[type='file'] {
      padding: 8px;
    }
    input:focus-visible,
    textarea:focus-visible {
      outline: 2px solid var(--color-heading);
      outline-offset: 1px;
    }
    input:disabled,
    textarea:disabled {
      opacity: 0.7;
      cursor: not-allowed;
    }
    .muted {
      color: var(--color-text-muted);
    }
    .field-note {
      margin: -8px 0 16px;
      font-size: 0.9em;
    }
    .photo {
      display: flex;
      gap: 16px;
      align-items: flex-start;
      margin-top: 16px;
    }
    .photo-fields {
      flex: 1;
      min-width: 0;
    }
    .photo-fields label:first-child {
      margin-top: 0;
    }
    .preview {
      flex: none;
      width: 96px;
      height: 96px;
      border-radius: 50%;
      object-fit: cover;
    }
    .preview.empty {
      display: grid;
      place-items: center;
      padding: 8px;
      border: 2px dashed var(--color-border-soft);
      font-size: 12px;
      text-align: center;
      color: var(--color-text-muted);
    }
    .links {
      margin: 24px 0;
      padding: 0 16px;
      border: 1px solid var(--color-border-soft);
      border-radius: 8px;
    }
    .links legend {
      padding: 0 6px;
      font-weight: bold;
    }
    .links > p {
      margin: 4px 0 0;
      font-size: 14px;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
    }
    .actions button {
      margin: 0;
      min-height: 44px;
      padding: 10px 20px;
      font-size: 16px;
    }
    .sessions {
      margin-top: 32px;
      padding: 0;
      text-align: left;
    }
    .kit {
      text-align: left;
    }
    .kit h2 {
      margin-top: 16px;
    }
    .response h2,
    .response p {
      text-align: left;
    }
    .answers {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
    }
    .answers p {
      flex-basis: 100%;
      margin: 0;
    }
    .answers button {
      margin: 0;
    }
    button.plain {
      padding: 0;
      background: none;
      color: var(--color-heading);
      text-decoration: underline;
    }
    .unsaved-bar {
      display: none;
    }
    @media (max-width: 720px) {
      .unsaved-bar {
        position: sticky;
        bottom: 0;
        display: flex;
        gap: 12px;
        align-items: center;
        justify-content: space-between;
        margin: 0 -16px;
        padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
        border-top: 1px solid var(--color-border-soft);
        background: var(--color-bg);
        box-shadow: 0 -4px 12px rgb(0 0 0 / 12%);
        font-weight: bold;
      }
      .unsaved-bar button {
        margin: 0;
        min-height: 44px;
        padding: 10px 24px;
        font-size: 16px;
      }
      .photo {
        flex-direction: column;
      }
    }
  `,
  imports: [FormsModule, SpeakerChecklistComponent, SpeakerKitComponent, SpeakerSessionsComponent],
})
export class SpeakerInviteEditComponent implements UnsavedChangesForm {
  ds = inject(DataService);
  private authService = inject(AuthService);
  private isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private params = toSignal(inject(ActivatedRoute).paramMap, { requireSync: true });
  private now = tickingClock();

  readonly limits = SPEAKER_LIMITS;
  readonly year = environment.year;

  saving = signal(false);
  status = signal('');
  uploading = signal(false);
  uploadStatus = signal('');
  token = computed(() => this.params().get('token'));
  sessionCount = computed(() =>
    this.access.hasValue()
      ? this.ds.sessionsFor(this.access.value(), { unpublished: true }).length
      : 0,
  );
  /** True starting 1 day after the speaker's last talk concludes, locking their bio. */
  bioLocked = computed(
    () =>
      this.access.hasValue() &&
      isSpeakerBioLocked(this.access.value(), this.ds.allSessions(), this.now()),
  );

  /** Resolves to the invited speaker's key once this visitor may edit them. */
  access = resource({
    params: () => (this.isBrowser ? this.params().get('token') : undefined),
    loader: async ({ params: token }) => {
      const invite = (await get(this.ds.ref(`speakerInvites/${token}`))).val() as SpeakerInvite;
      if (!invite?.speaker) {
        throw new Error('No such invite');
      }
      const auth = await this.authService.loadAuth();
      await auth.authStateReady();
      if (!auth.currentUser) {
        await signInAnonymously(auth);
      }
      const uid = auth.currentUser.uid;
      if (!(await this.authService.checkAdmin())) {
        await set(this.ds.ref(`speakerGrants/${uid}`), { token, speaker: invite.speaker });
      }
      await this.ds.loadSpeakerLink(token);
      return invite.speaker;
    },
  });

  private original = computed<Speaker | undefined>(() =>
    this.access.hasValue() ? this.ds.speaker(this.access.value()) : undefined,
  );

  /**
   * Working copy for the form. Preserves unsaved edits (including a freshly uploaded photo) when
   * live RTDB updates arrive, while picking up live changes on untouched fields (e.g., published).
   */
  speaker = linkedSignal<Speaker | undefined, Speaker | undefined>({
    source: this.original,
    computation: (next, previous) => mergeDraft(previous?.source, previous?.value, next),
  });

  private sessionForms = viewChild(SpeakerSessionsComponent);

  savingAll = signal(false);

  firstName = computed(() => this.original()?.name?.trim().split(/\s+/)[0] ?? '');

  /** The speaker checklist, from what's saved. */
  checklist = computed(() => {
    const speaker = this.original();
    if (!speaker) return undefined;
    return speakerChecklist(speaker, this.ds.sessionsFor(speaker.$key, { unpublished: true }), {
      showSchedule: this.ds.showSchedule(),
      confirmations: this.ds.timeConfirmations(),
      nameOf: (key) => this.ds.speaker(key)?.name,
    });
  });

  constructor() {
    warnOnPageUnload(this);
    if (this.isBrowser) {
      // Picks up organizers' changes when the speaker comes back to the page.
      const refresh = () => {
        if (document.visibilityState === 'visible' && this.access.hasValue()) void this.reload();
      };
      document.addEventListener('visibilitychange', refresh);
      inject(DestroyRef).onDestroy(() => {
        document.removeEventListener('visibilitychange', refresh);
        this.ds.speakerLink.set(undefined);
      });
    }
  }

  /** Reads the speaker and sessions again. What's on the page stays if that fails. */
  private async reload() {
    try {
      await this.ds.loadSpeakerLink(this.token());
    } catch (error) {
      console.warn('Could not refresh the speaker page', error);
    }
  }

  /** Sessions from accepted Proposals, and whether the speaker said they'll give them. */
  responses = computed(() => {
    const responses = this.ds.speakerLink()?.responses ?? {};
    return (this.ds.speakerLink()?.sessions ?? [])
      .filter((session) => responses[session.$key])
      .map((session) => ({ session, status: responses[session.$key] }));
  });
  responding = signal('');
  responseError = signal('');
  /** The session whose "I can't make it" is waiting to be confirmed. */
  declining = signal('');

  async respond(session: Session, response: 'confirmed' | 'declined') {
    this.responding.set(session.$key);
    this.responseError.set('');
    try {
      const answer = await fetch(
        `/api/speaker-edit/${this.token()}/sessions/${encodeURIComponent(session.$key)}/response`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ response }),
        },
      );
      const result = await answer.json().catch(() => ({}));
      if (!answer.ok) throw new Error(result.error ?? `That didn't work (${answer.status})`);
      this.declining.set('');
      await this.reload();
    } catch (error) {
      this.responseError.set(error.message);
    } finally {
      this.responding.set('');
    }
  }

  hasUnsavedChanges() {
    return this.profileChanged() || !!this.sessionForms()?.hasUnsavedChanges();
  }

  private profileChanged() {
    const original = this.original();
    const current = this.speaker();
    return this.bioLocked()
      ? formChanged({ ...original, bio: undefined }, { ...current, bio: undefined })
      : formChanged(original, current);
  }

  /** Checklist item ids whose fields have changes that aren't saved yet. */
  unsavedItems(): string[] {
    const original = this.original() ?? {};
    const current = this.speaker() ?? {};
    const changed = (...fields: (keyof Speaker)[]) =>
      fields.some((field) =>
        formChanged({ [field]: original[field] }, { [field]: current[field] }),
      );
    const ids: string[] = [];
    if (changed('imageUrl')) ids.push('photo');
    if (changed('name')) ids.push('name');
    if (!this.bioLocked() && changed('bio')) ids.push('bio');
    if (changed('website', 'linkedin', 'twitter', 'bluesky', 'mastodon')) ids.push('links');
    return [...ids, ...(this.sessionForms()?.unsavedItemIds() ?? [])];
  }

  /** Checklist item ids the speaker can no longer change, because their talk is over. */
  lockedItems(): string[] {
    return [...(this.bioLocked() ? ['bio'] : []), ...(this.sessionForms()?.lockedItemIds() ?? [])];
  }

  /** Saves the profile and every session with unsaved changes (the bar on phones). */
  async saveAll() {
    this.savingAll.set(true);
    try {
      const speaker = this.speaker();
      if (speaker && this.profileChanged()) await this.save(speaker);
      await this.sessionForms()?.saveAll();
    } finally {
      this.savingAll.set(false);
    }
  }

  /**
   * Uploads through the server, since the Storage rules only let admins upload. The photo is
   * shown in the form and kept once the speaker saves.
   */
  async upload(speaker: Speaker, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size >= 5 * 1024 * 1024) {
      this.uploadStatus.set('That photo is too big. Please choose one under 5 MB.');
      input.value = '';
      return;
    }
    this.uploading.set(true);
    this.uploadStatus.set('Uploading...');
    try {
      const response = await fetch(`/api/speaker-edit/${this.params().get('token')}/photo`, {
        method: 'POST',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error ?? `Upload failed (${response.status})`);
      }
      speaker.imageUrl = result.imageUrl;
      this.uploadStatus.set('Uploaded. Save your profile to use this photo.');
    } catch (err) {
      console.error('Unable to upload photo', err);
      this.uploadStatus.set(`Sorry, the upload failed: ${err.message}`);
    } finally {
      this.uploading.set(false);
      input.value = '';
    }
  }

  async save(speaker: Speaker) {
    this.saving.set(true);
    this.status.set('');
    const before = this.original();
    const locked = this.bioLocked();
    try {
      const payload: Partial<Speaker> = {};
      for (const field of SPEAKER_EDITABLE) {
        if (locked && field === 'bio') continue;
        payload[field] = speaker[field]?.trim() || undefined;
      }
      payload.twitter = payload.twitter?.replace(/^@/, '') || undefined;
      payload.bluesky = blueskyHandle(payload.bluesky);
      payload.mastodon = mastodonAddress(payload.mastodon);

      const response = await fetch(`/api/speaker-edit/${this.token()}/profile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error ?? `Saving failed (${response.status})`);
      }
      // Sync normalized values onto the working copy so it matches the saved record when RTDB echoes.
      Object.assign(speaker, payload);
      await this.reload();
      this.status.set('Saved. Thanks!');
      // The server made the change; the edit log entry comes from here, where it's known who's
      // signed in.
      void this.ds.recordEdit('speakers', speaker.$key, 'update', before, payload);
    } catch (err) {
      console.error('Unable to save speaker', err);
      this.status.set(`Sorry, saving failed: ${err.message}`);
    } finally {
      this.saving.set(false);
    }
  }
}
