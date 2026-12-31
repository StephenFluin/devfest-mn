import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { get, push, remove, serverTimestamp, set } from 'firebase/database';

import { environment } from '../../environments/environment';
import { AuthService } from '../realtime-data/auth.service';
import { objectResource } from '../realtime-data/firebase';
import { DataService, SpeakerInvite } from '../shared/data.service';
import {
  Decision,
  formatLabel,
  ProposalRow,
  proposalRows,
  ProposalStatus,
  Submitter,
  SubmitterDecisions,
} from '../shared/proposals';
import { emailList } from '../shared/volunteering';
import { CopyButtonComponent } from './copy-button.component';

type Filter = ProposalStatus | 'all';

const FILTERS: { value: Filter; label: string; empty: string }[] = [
  { value: 'undecided', label: 'To decide', empty: 'Nothing left to decide.' },
  { value: 'accepted', label: 'Accepted', empty: 'Nothing accepted yet.' },
  { value: 'declined', label: 'Declined', empty: 'Nothing declined.' },
  { value: 'withdrawn', label: 'Withdrawn', empty: 'Nobody has withdrawn a proposal.' },
  { value: 'all', label: 'All', empty: 'No proposals yet.' },
];

/**
 * What people submitted to the call for speakers, for Admins to accept or decline. Accepting makes
 * an unpublished speaker (once per person) with a speaker link, and an unpublished session, filled in
 * from the Proposal. Nothing here emails anyone: Admins send the Invite from the speaker's page.
 *
 * Hiding who submitted a Proposal while reviewing, to reduce bias, was considered. Speakers are a big
 * draw for the conference, though, so a talk can't be fully decoupled from who's giving it, and
 * reviewers see both.
 */
@Component({
  template: `
    <div class="page-header">
      <div>
        <h2>Proposals</h2>
        <p class="muted">
          Sessions submitted to the call for speakers. Accepting one adds an unpublished speaker and
          session. Nobody is emailed about a decision, so contact them yourself.
        </p>
      </div>
      @if (emails(); as emails) {
        <app-copy-button
          [text]="emails"
          caption="Copy emails"
          label="Copy the emails of everyone shown"
        />
      }
    </div>

    @if (error(); as error) {
      <p class="error" role="alert">{{ error }}</p>
    }

    <div class="segmented" role="group" aria-label="Show proposals">
      @for (option of filters; track option.value) {
        <button
          type="button"
          [class.selected]="filter() === option.value"
          [attr.aria-pressed]="filter() === option.value"
          (click)="filter.set(option.value)"
        >
          {{ option.label }} <span class="count">{{ count(option.value) }}</span>
        </button>
      }
    </div>

    @if (submitters.failed() || decisions.failed()) {
      <p class="error" role="alert">
        Couldn't load the proposals. If this page is new, deploy the database rules (see the
        README).
      </p>
    } @else if (!submitters.loaded() || !decisions.loaded()) {
      <p class="muted" role="status">Loading proposals…</p>
    } @else {
      @for (row of visible(); track row.key) {
        <article class="card" [attr.aria-labelledby]="'proposal-' + row.key">
          <h3 [id]="'proposal-' + row.key">{{ row.proposal.title }}</h3>
          <p class="muted">
            {{ row.submitter.name
            }}{{ row.submitter.company ? ', ' + row.submitter.company : '' }} ·
            {{ formatLabel(row.proposal.format) }} · Submitted
            {{ row.proposal.submittedAt | date: 'MMM d' }}
            @if (edited(row)) {
              · Edited {{ row.proposal.updatedAt | date: 'MMM d' }}
            }
          </p>
          <p class="text">{{ row.proposal.abstract }}</p>
          @if (row.proposal.notes) {
            <h4>Notes for the organizers</h4>
            <p class="text">{{ row.proposal.notes }}</p>
          }
          <h4>About {{ row.submitter.name }}</h4>
          <p class="text">{{ row.submitter.bio }}</p>
          <p class="links">
            <a [href]="'mailto:' + row.submitter.email">{{ row.submitter.email }}</a>
            @if (row.submitter.website) {
              <a [href]="row.submitter.website" target="_blank" rel="noopener nofollow">Website</a>
            }
            @if (row.submitter.linkedin) {
              <a [href]="row.submitter.linkedin" target="_blank" rel="noopener nofollow"
                >LinkedIn</a
              >
            }
          </p>

          @if (row.status === 'withdrawn') {
            <p>
              <strong>Withdrawn {{ row.proposal.withdrawnAt | date: 'MMM d' }}.</strong>
              @if (session(row); as session) {
                It had been accepted, and its
                <a [routerLink]="['/admin/sessions', session, 'edit']">session</a> is still there.
              }
            </p>
          } @else {
            <div class="actions">
              @switch (row.status) {
                @case ('undecided') {
                  <button mat-flat-button type="button" [disabled]="!!busy()" (click)="accept(row)">
                    {{ busy() === row.key ? 'Saving…' : 'Accept' }}
                  </button>
                  <button
                    mat-stroked-button
                    type="button"
                    [disabled]="!!busy()"
                    (click)="decline(row)"
                  >
                    Decline
                  </button>
                }
                @case ('accepted') {
                  <strong>Accepted</strong>
                  @if (session(row); as session) {
                    <a mat-button [routerLink]="['/admin/sessions', session, 'edit']"
                      >Open session</a
                    >
                  } @else if (ds.schedule.loaded()) {
                    <span class="muted">Its session was deleted.</span>
                    <button
                      mat-button
                      type="button"
                      [disabled]="!!busy()"
                      (click)="reconsider(row)"
                    >
                      Move back to undecided
                    </button>
                  }
                  @if (row.speaker && ds.speaker(row.speaker)) {
                    <a mat-button [routerLink]="['/admin/speakers', row.speaker, 'edit']"
                      >Open speaker to email their invite</a
                    >
                  }
                }
                @case ('declined') {
                  <strong>Declined</strong>
                  <button mat-button type="button" [disabled]="!!busy()" (click)="reconsider(row)">
                    Move back to undecided
                  </button>
                }
              }
            </div>
          }
        </article>
      } @empty {
        <p class="muted" role="status">{{ emptyText() }}</p>
      }
    }
  `,
  styles: `
    .segmented {
      display: inline-flex;
      flex-wrap: wrap;
      margin-bottom: 16px;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 999px;
      overflow: hidden;
    }
    .segmented button {
      padding: 8px 16px;
      border: 0;
      border-left: 1px solid var(--mat-sys-outline);
      background: transparent;
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-label-large);
      cursor: pointer;
    }
    .segmented button:first-child {
      border-left: 0;
    }
    .segmented button:hover {
      background: var(--mat-sys-surface-container-high);
    }
    .segmented button.selected {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .segmented .count {
      margin-left: 4px;
      color: var(--mat-sys-on-surface-variant);
      font-variant-numeric: tabular-nums;
    }
    h3,
    .text {
      overflow-wrap: anywhere;
    }
    .text {
      max-width: 75ch;
      white-space: pre-line;
    }
    h4 {
      margin: 16px 0 4px;
      font: var(--mat-sys-title-small);
    }
    .actions button {
      margin: 0;
    }
    .links {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 16px;
    }
  `,
  imports: [CopyButtonComponent, DatePipe, MatButtonModule, RouterLink],
})
export class ProposalsComponent {
  ds = inject(DataService);
  private auth = inject(AuthService);
  readonly formatLabel = formatLabel;
  readonly filters = FILTERS;

  submitters = objectResource<Record<string, Submitter>>(() => this.ds.ref('proposals'), {
    initialValue: {},
  });
  decisions = objectResource<Record<string, SubmitterDecisions>>(
    () => this.ds.ref('proposalDecisions'),
    { initialValue: {} },
  );

  private rows = computed(() => proposalRows(this.submitters(), this.decisions()));
  filter = signal<Filter>('undecided');
  visible = computed(() =>
    this.rows().filter((row) => this.filter() === 'all' || row.status === this.filter()),
  );
  emails = computed(() => emailList(this.visible().map((row) => row.submitter.email)));
  emptyText = computed(() => FILTERS.find((option) => option.value === this.filter())?.empty);

  /** The key of the Proposal being saved. */
  busy = signal('');
  error = signal('');

  count(filter: Filter) {
    return this.rows().filter((row) => filter === 'all' || row.status === filter).length;
  }

  /** Whether it changed after it was sent; the two times match on a new one. */
  edited({ proposal }: ProposalRow) {
    return (proposal.updatedAt ?? 0) > (proposal.submittedAt ?? 0);
  }

  /** The session made from an accepted Proposal, while it still exists. */
  session(row: ProposalRow): string | undefined {
    const key = row.decision?.session;
    return this.ds.schedule().some((session) => session.$key === key) ? key : undefined;
  }

  accept(row: ProposalRow) {
    return this.change(row, async () => {
      const speaker = await this.speakerFor(row);
      const session = this.ds.save('schedule', {
        title: row.proposal.title,
        description: row.proposal.abstract,
        published: false,
        speakers: { [push(this.ds.ref('schedule')).key]: speaker },
      });
      await session;
      await this.decide(row, { decision: 'accepted', session: session.key });
    });
  }

  decline(row: ProposalRow) {
    return this.change(row, () => this.decide(row, { decision: 'declined' }));
  }

  reconsider(row: ProposalRow) {
    return this.change(row, () => remove(this.decisionRef(row)));
  }

  private decisionRef(row: ProposalRow) {
    return this.ds.ref(`proposalDecisions/${row.submitterKey}/talks/${row.key}`);
  }

  private decide(row: ProposalRow, decision: Pick<Decision, 'decision' | 'session'>) {
    return set(this.decisionRef(row), {
      ...decision,
      at: serverTimestamp(),
      by: this.auth.email(),
    });
  }

  /**
   * The key of the submitter's speaker: the one made for an earlier Proposal, one already invited
   * at the same email, or a new unpublished one with a speaker link.
   */
  private async speakerFor({ submitterKey, submitter, speaker }: ProposalRow): Promise<string> {
    if (speaker && this.ds.speaker(speaker)) return speaker;
    let key = await this.invitedSpeaker(submitter.email);
    if (!key) {
      const { name, bio, company, website, linkedin, email } = submitter;
      const saved = this.ds.save('speakers', {
        name,
        bio,
        company,
        website,
        linkedin,
        published: false,
      });
      await saved;
      key = saved.key;
      await this.ds.createSpeakerInvite(key, name, email);
      // Before the year's Eventbrite event exists there's nothing to make a code for. Saving the
      // speaker later makes it.
      if (environment.eventbriteEventId) await this.ds.ensureSpeakerPromoCode(key);
    }
    await set(this.ds.ref(`proposalDecisions/${submitterKey}/speaker`), key);
    return key;
  }

  private async invitedSpeaker(email: string): Promise<string | undefined> {
    const invites: Record<string, SpeakerInvite> =
      (await get(this.ds.ref('speakerInvites'))).val() ?? {};
    return Object.values(invites).find(
      (invite) =>
        invite.email?.trim().toLowerCase() === email.toLowerCase() &&
        this.ds.speaker(invite.speaker),
    )?.speaker;
  }

  private async change(row: ProposalRow, save: () => Promise<unknown>) {
    if (this.busy()) return;
    this.busy.set(row.key);
    this.error.set('');
    try {
      await save();
    } catch (error) {
      console.error('Error saving a decision', error);
      this.error.set(`Couldn't save "${row.proposal.title}": ${error.message ?? error}`);
    } finally {
      this.busy.set('');
    }
  }
}
