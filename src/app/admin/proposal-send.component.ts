import { afterNextRender, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';

import { ProposalData, ProposalEmails } from './proposal-data.service';

/**
 * Send decisions: the exact email each submitter would get about their Proposals, to read before
 * sending. One person's Decisions go in one email, so it waits until all of theirs are made.
 */
@Component({
  template: `
    <div class="page-header">
      <div>
        <h2>Send decisions</h2>
        <p class="muted">
          Read each email, then send it. After that the decision stays, except that a waitlisted
          proposal can still be accepted or rejected later.
        </p>
      </div>
      <a mat-button routerLink="/admin/proposals/results">Back to results</a>
    </div>

    @if (error(); as error) {
      <p class="error" role="alert">{{ error }}</p>
    }
    @if (message(); as message) {
      <p role="status">{{ message }}</p>
    }
    @if (people(); as people) {
      @if (ready().length > 1) {
        <p>
          @if (confirming()) {
            Email {{ ready().length }} people now?
            <button mat-flat-button type="button" [disabled]="!!busy()" (click)="sendAll()">
              Yes, send them all
            </button>
            <button mat-button type="button" (click)="confirming.set(false)">Cancel</button>
          } @else {
            <button
              mat-stroked-button
              type="button"
              [disabled]="!!busy()"
              (click)="confirming.set(true)"
            >
              Send all {{ ready().length }}…
            </button>
          }
        </p>
      }
      @for (person of ready(); track person.submitterKey) {
        <article class="card">
          <h3>{{ person.name }}</h3>
          @for (email of person.emails; track email.to) {
            <p class="muted">
              To {{ email.to }}{{ email.cc?.length ? ' · Cc ' + email.cc.join(', ') : '' }}
            </p>
            <p>
              <strong>{{ email.subject }}</strong>
            </p>
            <p class="text">{{ email.text }}</p>
          }
          <button mat-flat-button type="button" [disabled]="!!busy()" (click)="sendOne(person)">
            {{ busy() === person.submitterKey ? 'Sending…' : 'Send to ' + person.name }}
          </button>
        </article>
      } @empty {
        <p class="muted" role="status">No decisions are ready to send.</p>
      }
      @if (waiting().length) {
        <h3>Waiting</h3>
        <ul>
          @for (person of waiting(); track person.submitterKey) {
            <li>
              <strong>{{ person.name }}</strong>: {{ person.waiting }}
            </li>
          }
        </ul>
      }
    } @else if (!error()) {
      <p class="muted" role="status">Loading emails…</p>
    }
  `,
  styles: `
    .text {
      max-width: 75ch;
      padding: 12px 16px;
      border-left: 3px solid var(--mat-sys-outline-variant);
      overflow-wrap: anywhere;
      white-space: pre-line;
    }
    button {
      margin: 0;
    }
  `,
  imports: [MatButtonModule, RouterLink],
  providers: [ProposalData],
})
export class ProposalSendComponent {
  private data = inject(ProposalData);

  people = signal<ProposalEmails[] | undefined>(undefined);
  ready = computed(() => (this.people() ?? []).filter((person) => !person.waiting));
  waiting = computed(() => (this.people() ?? []).filter((person) => person.waiting));
  confirming = signal(false);
  /** The submitter being emailed. */
  busy = signal('');
  error = signal('');
  message = signal('');

  constructor() {
    afterNextRender(() => void this.load());
  }

  private async load() {
    try {
      this.people.set(await this.data.emails());
    } catch (error) {
      this.error.set(error.message);
    }
  }

  async sendOne(person: ProposalEmails) {
    if (await this.send(person)) this.message.set(`Sent to ${person.name}.`);
    await this.load();
  }

  async sendAll() {
    this.confirming.set(false);
    const people = this.ready();
    let sent = 0;
    for (const person of people) {
      if (!(await this.send(person))) break;
      this.message.set(`Sent ${++sent} of ${people.length}.`);
      // Resend refuses more than a few emails a second.
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    await this.load();
  }

  private async send(person: ProposalEmails): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(person.submitterKey);
    this.error.set('');
    this.message.set('');
    try {
      await this.data.sendEmails(person);
      return true;
    } catch (error) {
      this.error.set(`${person.name}: ${error.message}`);
      return false;
    } finally {
      this.busy.set('');
    }
  }
}
