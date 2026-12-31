import { Component, computed, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { DataService, Session } from '../shared/data.service';
import { AuthService } from '../realtime-data/auth.service';
import { OurMeta } from '../our-meta.service';
import { FormsModule } from '@angular/forms';
import { environment } from '../../environments/environment';
import { ticketsOnSale } from '../shared/tickets-on-sale';
import { inviteLink, sendInviteEmail } from '../speaker-invite/invite-email';
import { slugify } from '../shared/slug';
import { SpeakerManagementComponent } from './speaker-management.component';
import { eventDateDisplay } from '../shared/event-date';

@Component({
  templateUrl: './speakers.component.html',

  imports: [FormsModule, SpeakerManagementComponent, RouterLink],
})
export class SpeakersComponent {
  ds = inject(DataService);
  router = inject(Router);
  auth = inject(AuthService);

  speakers = this.ds.speakers;
  publishedCount = computed(() => this.speakers().filter((speaker) => speaker.published).length);
  slugify = slugify;
  environment = environment;
  eventDateDisplay = eventDateDisplay;
  ticketsOnSale = ticketsOnSale();
  publication = signal<'all' | 'published' | 'unpublished'>('all');

  visibleSpeakers = computed(() => {
    const admin = this.auth.isAdmin();
    return this.speakers().filter((speaker) => {
      if (!admin) return speaker.published;
      return (
        this.publication() === 'all' || !!speaker.published === (this.publication() === 'published')
      );
    });
  });

  /**
   * Each speaker's sessions, for the talk titles on their tile. Admins also see unpublished and
   * placeholder sessions, marked on the tile, so they can spot what still needs filling in.
   */
  talks = computed(() => {
    const talks = new Map<string, Session[]>();
    const sessions = this.auth.isAdmin() ? this.ds.schedule() : this.ds.publishedSchedule();
    for (const session of sessions) {
      if (!session.title && !this.auth.isAdmin()) continue;
      for (const key of Object.values(session.speakers ?? {})) {
        talks.set(key, [...(talks.get(key) ?? []), session]);
      }
    }
    return talks;
  });

  initials = (name = '') =>
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();

  copiedSent = signal(false);

  /** Copies the edit link of the speaker just invited. */
  async copySent(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      this.copiedSent.set(true);
      setTimeout(() => this.copiedSent.set(false), 2000);
    } catch {
      prompt('Copy this link:', link);
    }
  }

  showInvite = signal(false);
  inviteName = signal('');
  inviteEmail = signal('');
  sending = signal(false);
  /** The invite just created, so the admin can copy the link if the email didn't go out. */
  sent = signal<{ name: string; link: string; error?: string } | null>(null);

  constructor() {
    const meta = inject(OurMeta);
    // Name a few speakers so the page shows up for searches on them.
    effect(() => {
      const names = this.speakers()
        .filter((speaker) => speaker.published && speaker.name)
        .map((speaker) => speaker.name);
      if (!names.length) return;
      const listed =
        names.length > 3
          ? `${names.slice(0, 3).join(', ')} and more`
          : names.join(', ').replace(/, ([^,]*)$/, ' and $1');
      meta.setDescription(
        `Meet the speakers at DevFestMN ${environment.year}, ${eventDateDisplay()} in Minneapolis, including ${listed}.`,
      );
    });
  }

  /**
   * Updates an invite field, splitting a pasted address like `Luke Schlangen <luke@example.com>`
   * into the name and email fields whichever field it lands in.
   */
  setInviteField(
    field: 'name' | 'email',
    value: string,
    nameInput: HTMLInputElement,
    emailInput: HTMLInputElement,
  ) {
    const match = value.match(/^\s*"?([^"<]*?)"?\s*<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/);
    if (match) {
      // Write the inputs directly too: if a model value didn't change, Angular won't redraw it.
      this.inviteName.set(match[1] || this.inviteName());
      this.inviteEmail.set(match[2]);
      nameInput.value = this.inviteName();
      emailInput.value = this.inviteEmail();
    } else if (field === 'name') {
      this.inviteName.set(value);
    } else {
      this.inviteEmail.set(value);
    }
  }

  async sendInvite() {
    const name = this.inviteName().trim();
    const email = this.inviteEmail().trim();
    if (!name || !email || this.sending()) return;
    this.sending.set(true);
    try {
      const token = await this.ds.inviteSpeaker(name, email);
      this.inviteName.set('');
      this.inviteEmail.set('');
      this.showInvite.set(false);
      try {
        await sendInviteEmail(await this.auth.idToken(), token);
        this.sent.set({ name, link: inviteLink(token) });
      } catch (err) {
        this.sent.set({ name, link: inviteLink(token), error: err.message });
      }
    } catch (err) {
      console.error('Unable to invite speaker', err);
      alert('Unable to invite speaker: ' + err);
    } finally {
      this.sending.set(false);
    }
  }

  addSpeaker() {
    this.router.navigate(['/', 'admin', 'speakers', 'new', 'edit']);
  }
}
