import { Component, inject, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { AuthService } from '../realtime-data/auth.service';
import { DataService } from '../shared/data.service';
import { inviteLink, sendInviteEmail } from '../speaker-invite/invite-email';
import { CopyButtonComponent } from './copy-button.component';

/** Invites a speaker: creates them, unpublished, and emails them their private speaker link. */
@Component({
  selector: 'app-speaker-invite-form',
  template: `
    <section class="card" aria-labelledby="invite-heading">
      <h3 id="invite-heading">Invite a speaker</h3>
      <p class="muted">
        Creates an unpublished speaker and session, and emails them a private link to fill in both.
      </p>
      <form class="invite" (submit)="send($event)">
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Name</mat-label>
          <input
            matInput
            name="name"
            required
            autocomplete="off"
            [value]="name()"
            (input)="setField('name', $any($event.target).value)"
          />
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Email</mat-label>
          <!-- Not type="email", which would strip a pasted "Name <address>" before it can be split. -->
          <input
            matInput
            name="email"
            inputmode="email"
            required
            autocomplete="off"
            [value]="email()"
            (input)="setField('email', $any($event.target).value)"
          />
        </mat-form-field>
        <button mat-flat-button type="submit" [disabled]="sending()">
          {{ sending() ? 'Sending…' : 'Send invite' }}
        </button>
        <button mat-button type="button" (click)="closed.emit()">Close</button>
      </form>
      <div role="status">
        @if (error(); as error) {
          <p class="error">{{ error }}</p>
        }
        @if (sent(); as sent) {
          <p class="sent">
            @if (sent.error) {
              Created {{ sent.name }}, but the email failed ({{ sent.error }}). Send it again from
              their editor, or give them the link yourself:
            } @else {
              Emailed {{ sent.name }} their link:
            }
            <a [href]="sent.link">{{ sent.link }}</a>
            <app-copy-button [text]="sent.link" label="speaker link" />
          </p>
        }
      </div>
    </section>
  `,
  styles: `
    .invite {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
    }
    .invite mat-form-field {
      flex: 1 1 220px;
      width: auto;
    }
    .sent,
    .error {
      margin-top: 16px;
      overflow-wrap: anywhere;
    }
  `,
  imports: [CopyButtonComponent, MatButtonModule, MatFormFieldModule, MatInputModule],
})
export class SpeakerInviteFormComponent {
  private ds = inject(DataService);
  private auth = inject(AuthService);

  closed = output<void>();
  name = signal('');
  email = signal('');
  sending = signal(false);
  error = signal('');
  /** The invite just created, so its link can be copied if the email didn't go out. */
  sent = signal<{ name: string; link: string; error?: string } | undefined>(undefined);

  /** Splits an address pasted as `Ada Lovelace <ada@example.com>`, whichever field it lands in. */
  setField(field: 'name' | 'email', value: string) {
    const match = value.match(/^\s*"?([^"<]*?)"?\s*<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/);
    if (match) {
      this.name.set(match[1] || (field === 'name' ? '' : this.name()));
      this.email.set(match[2]);
    } else {
      this[field].set(value);
    }
  }

  async send(event: Event) {
    event.preventDefault();
    const name = this.name().trim();
    const email = this.email().trim();
    if (!name || !email || this.sending()) return;
    this.error.set('');
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) {
      this.error.set('Enter a full email address.');
      return;
    }
    this.sending.set(true);
    this.sent.set(undefined);
    try {
      const token = await this.ds.inviteSpeaker(name, email);
      this.name.set('');
      this.email.set('');
      const link = inviteLink(token);
      try {
        await sendInviteEmail(await this.auth.idToken(), token);
        this.sent.set({ name, link });
      } catch (error) {
        this.sent.set({ name, link, error: error.message });
      }
    } catch (error) {
      console.error('Unable to invite speaker', error);
      this.error.set(`Couldn't invite them: ${error.message ?? error}`);
    } finally {
      this.sending.set(false);
    }
  }
}
