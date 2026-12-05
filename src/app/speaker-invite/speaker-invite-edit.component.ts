import {
  Component,
  computed,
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

import { DataService, Speaker, SpeakerInvite } from '../shared/data.service';
import { AuthService } from '../realtime-data/auth.service';
import { SpeakerKitComponent } from './speaker-kit.component';
import { SpeakerSessionsComponent } from './speaker-sessions.component';
import {
  formChanged,
  mergeDraft,
  UnsavedChangesForm,
  warnOnPageUnload,
} from '../shared/unsaved-changes';
import { blueskyHandle, mastodonAddress } from '../shared/speaker-links';

/** Fields a speaker may edit on their own profile. Publishing stays with the organizers. */
const EDITABLE = [
  'name',
  'bio',
  'company',
  'twitter',
  'imageUrl',
  'website',
  'linkedin',
  'bluesky',
  'mastodon',
] as const;

/**
 * The page behind a speaker's invite link. Anyone with the link can edit that one speaker: the
 * visitor signs in anonymously (unless already signed in), then records a grant at
 * speakerGrants/<uid>, which the database rules only accept with a real invite token. Their sessions'
 * titles and descriptions are edited below the profile, through the server.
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
            <h1>Your DevFestMN speaker profile</h1>
            @if (speaker.published) {
              <section class="kit">
                <h2>Share your session</h2>
                <p>
                  Your page is live. Your followers and colleagues are exactly who DevFestMN is for,
                  so a post from you reaches people we can't. Here's one ready for each network;
                  edit away.
                </p>
                <app-speaker-kit [speaker]="speaker" />
              </section>
            } @else {
              <section class="kit">
                <h2>Share your session</h2>
                <p>
                  Once we publish your profile, your share card, your personal link and a ready-made
                  post for each network will appear here.
                </p>
              </section>
            }
            <p>
              Anyone with this page's link can edit your profile, so please keep it private. Your
              profile appears on the site once we publish your session.
            </p>
            <form (ngSubmit)="save(speaker)">
              <label>Name <input name="name" [(ngModel)]="speaker.name" required /></label>
              <label
                >Bio (Markdown)
                <textarea name="bio" [(ngModel)]="speaker.bio" rows="8"></textarea>
              </label>
              <label>Company <input name="company" [(ngModel)]="speaker.company" /></label>
              <label
                >Photo (PNG, JPEG or WebP, under 5 MB)
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  [disabled]="uploading()"
                  (change)="upload(speaker, $event)"
              /></label>
              @if (uploadStatus(); as uploadStatus) {
                <p role="status">{{ uploadStatus }}</p>
              }
              @if (speaker.imageUrl) {
                <img class="preview" [src]="speaker.imageUrl" alt="Your photo" />
              }
              <label
                >Or a photo URL <input name="imageUrl" type="url" [(ngModel)]="speaker.imageUrl"
              /></label>
              <fieldset class="links">
                <legend>Where people can find you (all optional)</legend>
                <label
                  >Website <input name="website" type="url" [(ngModel)]="speaker.website"
                /></label>
                <label
                  >LinkedIn profile URL
                  <input name="linkedin" type="url" [(ngModel)]="speaker.linkedin"
                /></label>
                <label
                  >Twitter / X handle
                  <input name="twitter" [(ngModel)]="speaker.twitter" placeholder="without the @"
                /></label>
                <label
                  >Bluesky handle
                  <input name="bluesky" [(ngModel)]="speaker.bluesky" placeholder="you.bsky.social"
                /></label>
                <label
                  >Mastodon address
                  <input
                    name="mastodon"
                    [(ngModel)]="speaker.mastodon"
                    placeholder="@you@mastodon.social"
                /></label>
              </fieldset>
              <button type="submit" [disabled]="saving()">Save profile</button>
              @if (status(); as status) {
                <span>{{ status }}</span>
              }
            </form>
            <section class="sessions">
              <h2>{{ sessionCount() === 1 ? 'Your session' : 'Your sessions' }}</h2>
              <app-speaker-sessions [speakerKey]="speaker.$key" [token]="token()" />
            </section>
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
      max-width: 640px;
      margin: 0 auto;
      padding: 16px;
      text-align: left;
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
    .preview {
      max-width: 160px;
      max-height: 160px;
    }
    .kit {
      padding: 24px;
      margin: 24px 0;
      border: 1px solid var(--color-border-soft);
      border-radius: 8px;
      text-align: left;
    }
    .kit h2 {
      margin-top: 0;
    }
    .sessions {
      margin-top: 32px;
    }
  `,
  imports: [FormsModule, SpeakerKitComponent, SpeakerSessionsComponent],
})
export class SpeakerInviteEditComponent implements UnsavedChangesForm {
  ds = inject(DataService);
  private authService = inject(AuthService);
  private isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private params = toSignal(inject(ActivatedRoute).paramMap, { requireSync: true });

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

  constructor() {
    warnOnPageUnload(this);
  }

  hasUnsavedChanges() {
    return (
      formChanged(this.original(), this.speaker()) || !!this.sessionForms()?.hasUnsavedChanges()
    );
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
    try {
      const changes: Speaker = { $key: speaker.$key };
      for (const field of EDITABLE) {
        changes[field] = speaker[field]?.trim() || undefined;
      }
      changes.twitter = changes.twitter?.replace(/^@/, '') || undefined;
      changes.bluesky = blueskyHandle(changes.bluesky);
      changes.mastodon = mastodonAddress(changes.mastodon);
      // Sync normalized values onto the working copy so it matches the saved record when RTDB echoes.
      Object.assign(speaker, changes);
      await this.ds.save('speakers', changes);
      this.status.set('Saved. Thanks!');
    } catch (err) {
      console.error('Unable to save speaker', err);
      this.status.set('Sorry, saving failed. Please try again.');
    } finally {
      this.saving.set(false);
    }
  }
}
