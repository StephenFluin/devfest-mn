import { Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TextFieldModule } from '@angular/cdk/text-field';

import { DataService, Session, Speaker, SpeakerInvite } from '../shared/data.service';
import { EditHistoryComponent } from './edit-history.component';
import { UploaderComponent } from './sffb/uploader.component';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { FormsModule } from '@angular/forms';
import { DatePipe, Location } from '@angular/common';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { environment } from '../../environments/environment';
import { slugify } from '../shared/slug';
import { inviteLink, sendInviteEmail, sendSpeakerKit } from '../speaker-invite/invite-email';
import { AuthService } from '../realtime-data/auth.service';
import { SpeakerKitComponent } from '../speaker-invite/speaker-kit.component';
import {
  formChanged,
  mergeDraft,
  UnsavedChangesForm,
  warnOnPageUnload,
} from '../shared/unsaved-changes';
import { blueskyHandle, mastodonAddress } from '../shared/speaker-links';
import { CopyButtonComponent } from './copy-button.component';
import { SpeakerChecklistComponent } from '../speaker-invite/speaker-checklist.component';
import { speakerChecklist } from '../speaker-invite/speaker-checklist';
import { SPEAKER_PLANNING_PATH } from './speaker-planning.component';

@Component({
  templateUrl: './speaker-edit.component.html',
  styles: `
    .session-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
    }
    .session-actions mat-form-field {
      min-width: 280px;
    }
    .profile {
      display: grid;
      grid-template-columns: 160px 1fr;
      gap: 24px;
      align-items: start;
    }
    @media (max-width: 640px) {
      .profile {
        grid-template-columns: 1fr;
      }
    }
    .photo img,
    .avatar.big {
      width: 160px;
      height: 160px;
      border-radius: 50%;
      object-fit: cover;
      font: var(--mat-sys-display-medium);
    }
    /* Clear of the hints under the links above it. */
    .photo-url {
      margin-top: 24px;
    }
    .share {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin: 8px 0 0;
    }
    /* A link with its Copy button beside it. */
    .link-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0 8px;
    }
    .link-row a {
      overflow-wrap: anywhere;
    }
    .checklist-card {
      margin-bottom: var(--admin-gap);
    }
  `,
  imports: [
    CopyButtonComponent,
    RouterLink,
    TextFieldModule,
    MatFormFieldModule,
    MatInputModule,
    FormsModule,
    MatCheckboxModule,
    MatButtonModule,
    UploaderComponent,
    DatePipe,
    SpeakerKitComponent,
    MatSelectModule,
    EditHistoryComponent,
    SpeakerChecklistComponent,
  ],
})
export class SpeakerEditComponent implements UnsavedChangesForm {
  ds = inject(DataService);
  route = inject(ActivatedRoute);
  router = inject(Router);
  environment = environment;
  slugify = slugify;

  private params = toSignal(this.route.paramMap, { requireSync: true });

  /** Where Back, Cancel, save and delete go: speaker planning if opened from there, else /speakers. */
  readonly back =
    (inject(Location).getState() as { returnTo?: string } | null)?.returnTo ===
    SPEAKER_PLANNING_PATH
      ? { path: SPEAKER_PLANNING_PATH, label: 'Back to speaker planning' }
      : { path: '/speakers', label: 'Back to speakers' };

  /** The speaker's checklist, from what's saved, as the speaker sees it. */
  checklist = computed(() => {
    const speaker = this.original();
    if (!speaker?.$key) return undefined;
    return speakerChecklist(speaker, this.ds.sessionsFor(speaker.$key, { unpublished: true }), {
      showSchedule: this.ds.showSchedule(),
      confirmations: this.ds.timeConfirmations(),
      nameOf: (key) => this.ds.speaker(key)?.name,
    });
  });

  confirmingTime = signal<string | undefined>(undefined);

  /** This speaker's time confirmation state for a session, if one is due. */
  timeState(session: Session) {
    const group = this.checklist()?.sessions.find((item) => item.session.$key === session.$key);
    return group?.confirmationDue ? group.confirmation : undefined;
  }

  /** For a speaker who confirmed some other way, such as by email. */
  async confirmTime(session: Session, speakerKey: string) {
    this.confirmingTime.set(session.$key);
    this.sessionStatus.set('');
    try {
      await this.ds.confirmTime(session, speakerKey);
      this.sessionStatus.set(`Marked the time for "${session.title || 'Untitled'}" as confirmed.`);
    } catch (error) {
      console.error('Error confirming time', error);
      this.sessionStatus.set(`Couldn't mark it confirmed: ${error.message ?? error}`);
    } finally {
      this.confirmingTime.set(undefined);
    }
  }

  sessionStatus = signal('');
  creatingSession = signal(false);
  saving = signal(false);
  deleting = signal(false);
  saveError = signal('');
  busy = computed(() => this.saving() || this.deleting());

  /** Sessions this speaker isn't on yet, by title, for Add to Existing Session. */
  otherSessions(speakerKey: string) {
    return this.ds
      .schedule()
      .filter((session) => !Object.values(session.speakers ?? {}).includes(speakerKey))
      .sort((a, b) => (a.title ?? '').localeCompare(b.title ?? ''));
  }

  /** Adds the speaker to a session's speakers, the same way the session editor does. */
  async addToSession(speaker: Speaker, sessionKey: string) {
    if (!sessionKey) return;
    const session = this.ds.schedule().find((item) => item.$key === sessionKey);
    try {
      await this.ds.addSpeakerToSession(sessionKey, speaker.$key);
      this.sessionStatus.set(`Added to "${session?.title || 'Untitled'}".`);
    } catch (error) {
      console.error('Error adding speaker to session', error);
      this.sessionStatus.set(`Couldn't add them: ${error.message ?? error}`);
    }
  }

  /** A new unpublished session with this speaker on it, opened in the session editor. */
  async createSession(speaker: Speaker) {
    if (this.creatingSession()) return;
    this.creatingSession.set(true);
    this.sessionStatus.set('');
    try {
      const session = this.ds.addPlaceholderSession(speaker.name ?? 'New speaker', speaker.$key);
      await session;
      await this.router.navigate(['/admin/sessions', session.key, 'edit']);
    } catch (err) {
      console.error('Error creating session', err);
      this.sessionStatus.set(`Couldn't create the session: ${err.message ?? err}`);
    } finally {
      this.creatingSession.set(false);
    }
  }

  private original = computed<Speaker | undefined>(() => {
    const params = this.params();
    if (params.get('id') === 'new') {
      return {};
    }
    return this.ds.speakers().find((item) => item.$key === params.get('id'));
  });

  /**
   * Working copy for the form. Preserves unsaved edits when live RTDB updates arrive (e.g.,
   * uploading/deleting photos in the gallery or another organizer editing), while picking up live
   * changes on untouched fields.
   */
  speakerData = linkedSignal<Speaker | undefined, Speaker | undefined>({
    source: this.original,
    computation: (next, previous) => mergeDraft(previous?.source, previous?.value, next),
  });

  /** Set once saved or deleted, when leaving the page no longer loses anything. */
  private finished = false;

  constructor() {
    warnOnPageUnload(this);
  }

  hasUnsavedChanges() {
    const edit = this.inviteEdit();
    return (
      !this.finished &&
      (formChanged(this.original(), this.speakerData()) ||
        (!!edit && edit.email.trim() !== edit.invite.email))
    );
  }

  auth = inject(AuthService);
  inviteLink = inviteLink;
  inviteStatus = signal('');
  inviteEmail = '';
  inviteBusy = signal(false);
  inviteEdit = signal<{ invite: SpeakerInvite; email: string } | null>(null);

  /** Invites sent to this speaker, whose links let them edit their own profile. */
  invites = resource({
    params: () => this.speakerData()?.$key,
    loader: ({ params }) => this.ds.invitesFor(params),
  });

  async createInvite(speaker: Speaker) {
    const email = this.inviteEmail.trim();
    if (!speaker.$key || !speaker.name?.trim() || !email || this.inviteBusy()) return;
    this.inviteBusy.set(true);
    this.inviteStatus.set('Creating invite link...');
    try {
      await this.ds.createSpeakerInvite(speaker.$key, speaker.name.trim(), email);
      this.inviteEmail = '';
      this.inviteStatus.set('Invite link created. Copy the link below or email it to the speaker.');
      this.invites.reload();
    } catch (err) {
      this.inviteStatus.set(`Couldn't create the invite link: ${err.message ?? err}`);
    } finally {
      this.inviteBusy.set(false);
    }
  }

  editInviteEmail(invite: SpeakerInvite) {
    this.inviteStatus.set('');
    this.inviteEdit.set({ invite, email: invite.email });
  }

  async saveInviteEmail() {
    const edit = this.inviteEdit();
    const email = edit?.email.trim();
    if (!email || email === edit.invite.email || this.inviteBusy()) return;
    this.inviteBusy.set(true);
    this.inviteStatus.set('Saving email…');
    try {
      await this.ds.updateSpeakerInviteEmail(edit.invite, email);
      this.invites.reload();
      this.inviteEdit.set(null);
      this.inviteStatus.set(
        `Email updated to ${email}. Use the invite email button to send the link.`,
      );
    } catch (err) {
      this.inviteStatus.set(`Couldn't update the email. ${err.message ?? err}`);
    } finally {
      this.inviteBusy.set(false);
    }
  }

  async resendInvite(token: string) {
    await this.email(() => sendInviteEmail, token);
  }

  /** Emails a published speaker their share card, link and ready-made posts. */
  async emailKit(token: string) {
    await this.email(() => sendSpeakerKit, token);
  }

  private async email(
    send: () => (idToken: string | undefined, token: string) => Promise<void>,
    token: string,
  ) {
    if (this.inviteBusy() || this.inviteEdit() || this.invites.isLoading()) return;
    this.inviteBusy.set(true);
    this.inviteStatus.set('Sending...');
    try {
      await send()(await this.auth.idToken(), token);
      this.inviteStatus.set('Sent.');
      this.invites.reload();
    } catch (err) {
      this.inviteStatus.set(err.message);
    } finally {
      this.inviteBusy.set(false);
    }
  }

  onPhotoDeleted(speaker: Speaker, url: string) {
    if (speaker.imageUrl === url) {
      speaker.imageUrl = undefined;
    }
  }

  async save(speaker: Speaker, event: Event) {
    event.preventDefault();
    if (this.busy() || this.inviteEdit() || this.inviteBusy()) return;
    this.saving.set(true);
    this.saveError.set('');
    try {
      speaker.bluesky = blueskyHandle(speaker.bluesky);
      speaker.mastodon = mastodonAddress(speaker.mastodon);
      const saved = this.ds.save('speakers', speaker);
      await saved;
      if (!speaker.promoCode && speaker.name?.trim()) {
        await this.ds.ensureSpeakerPromoCode(speaker.$key ?? saved.key);
      }
      this.finished = true;
      await this.router.navigateByUrl(this.back.path);
    } catch (err) {
      console.error('Error saving speaker', err);
      this.saveError.set(`Couldn't save the speaker: ${err.message ?? err}`);
    } finally {
      this.saving.set(false);
    }
  }

  async delete(speaker: Speaker) {
    if (
      this.busy() ||
      !confirm(`Delete ${speaker.name || 'this speaker'}? This can't be undone.`)
    ) {
      return;
    }
    this.deleting.set(true);
    this.saveError.set('');
    try {
      await this.ds.delete('speakers', speaker);
      this.finished = true;
      await this.router.navigateByUrl(this.back.path);
    } catch (err) {
      console.error('Error deleting speaker', err);
      this.saveError.set(`Couldn't delete the speaker: ${err.message ?? err}`);
    } finally {
      this.deleting.set(false);
    }
  }
}
