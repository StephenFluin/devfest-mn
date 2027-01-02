import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';

import { AuthService } from '../realtime-data/auth.service';
import { objectResource } from '../realtime-data/firebase';
import { DataService } from '../shared/data.service';
import {
  canChangeDecision,
  compareResults,
  isOwnProposal,
  Outcome,
  ProposalRow,
  ProposalStatus,
  recommendationLabel,
  ReviewResult,
  reviewResults,
  Reviews,
  tally,
} from '../shared/proposals';
import { emailList } from '../shared/volunteering';
import { CopyButtonComponent } from './copy-button.component';
import { ProposalData } from './proposal-data.service';
import { ProposalDetailsComponent } from './proposal-details.component';

type Filter = ProposalStatus | 'all';

const FILTERS: { value: Filter; label: string; empty: string }[] = [
  { value: 'undecided', label: 'To decide', empty: 'Nothing left to decide.' },
  { value: 'accepted', label: 'Accepted', empty: 'Nothing accepted yet.' },
  { value: 'waitlisted', label: 'Waitlist', empty: 'Nothing on the waitlist.' },
  { value: 'rejected', label: 'Rejected', empty: 'Nothing rejected.' },
  { value: 'withdrawn', label: 'Withdrawn', empty: 'Nobody has withdrawn a proposal.' },
  { value: 'all', label: 'All', empty: 'No proposals yet.' },
];

const ACTIONS: { outcome: Outcome; label: string; done: string }[] = [
  { outcome: 'accepted', label: 'Accept', done: 'Accepted' },
  { outcome: 'waitlisted', label: 'Waitlist', done: 'On the waitlist' },
  { outcome: 'rejected', label: 'Reject', done: 'Rejected' },
];

/**
 * Results: every Admin's Reviews together, strongest first, where one of them makes the final
 * Decision. Accepting makes an unpublished speaker and session from a copy of the Proposal; the
 * server does it (see decision-routes.ts). Nobody is emailed until Send decisions.
 */
@Component({
  template: `
    <div class="page-header">
      <div>
        <h2>Results</h2>
        <p class="muted">
          Everyone's reviews, strongest first. Accepting adds an unpublished speaker and session.
          Nobody is told until you send the decisions.
        </p>
      </div>
      <div class="actions">
        <a mat-button routerLink="/admin/proposals">Back to my review</a>
        <a mat-flat-button routerLink="/admin/proposals/send"
          >Send decisions{{ unsent() ? ' (' + unsent() + ')' : '' }}</a
        >
      </div>
    </div>

    @if (error(); as error) {
      <p class="error" role="alert">{{ error }}</p>
    }
    @if (data.failed() || reviews.failed()) {
      <p class="error" role="alert">
        Couldn't load the results. If this page is new, deploy the database rules (see the README).
      </p>
    } @else if (!data.loaded() || !reviews.loaded()) {
      <p class="muted" role="status">Loading results…</p>
    } @else {
      @if (unreviewed()) {
        <p class="notice">
          You haven't reviewed {{ unreviewed() }} of these yet.
          <a routerLink="/admin/proposals">Review them first</a> so the results don't sway you.
        </p>
      }
      <div class="filters">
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
        @if (emails(); as emails) {
          <app-copy-button
            [text]="emails"
            caption="Copy emails"
            label="Copy the emails of everyone shown"
          />
        }
      </div>

      @for (item of visible(); track item.row.key) {
        @let row = item.row;
        <article class="card" [attr.aria-labelledby]="'result-' + row.key">
          <h3 [id]="'result-' + row.key">{{ row.proposal.title }}</h3>
          <p class="muted">{{ row.submitter.name }}</p>

          @if (item.own) {
            <p>
              This is your own proposal, so its reviews are hidden and another organizer decides.
            </p>
          } @else {
            <p>
              <strong>{{ tally(item.reviews) }}</strong>
            </p>
            @if (item.reviews.length) {
              <ul class="reviews">
                @for (review of item.reviews; track review.by) {
                  <li>
                    <strong>{{ recommendationLabel(review.recommendation) }}</strong>
                    @if (review.place) {
                      · ranked {{ review.place }} of {{ review.outOf }}
                    }
                    <span class="muted">· {{ review.by }}</span>
                    @if (review.comment) {
                      <p class="comment">{{ review.comment }}</p>
                    }
                  </li>
                }
              </ul>
            }
          }
          <details>
            <summary>Read the proposal</summary>
            <app-proposal-details [row]="row" />
          </details>

          @if (row.status === 'withdrawn') {
            <p>
              <strong>Withdrawn {{ row.proposal.withdrawnAt | date: 'MMM d' }}.</strong>
              @if (row.decision?.decision === 'accepted') {
                It had been accepted.
              }
            </p>
          } @else if (row.decision) {
            <p>
              <strong>{{ doneLabel(row) }}</strong> by {{ row.decision.by }},
              {{ row.decision.at | date: 'MMM d' }}.
              @if (row.decision.emailedAt) {
                Emailed {{ row.decision.emailedAt | date: 'MMM d' }}.
              } @else if (row.decision.emailStartedAt) {
                Its email didn't finish sending. Try again from Send decisions.
              } @else {
                Not emailed yet.
              }
            </p>
            @if (editedSince(row)) {
              <p class="notice">
                They edited this proposal after it was decided. The decision, and any session made
                from it, uses the earlier version.
              </p>
            }
          }
          @for (answer of answers(row); track answer.speaker) {
            <p>
              @switch (answer.status) {
                @case ('confirmed') {
                  <strong>{{ answer.name }} confirmed.</strong>
                }
                @case ('declined') {
                  <strong>{{ answer.name }} can't make it.</strong>
                  @if (published(row)) {
                    The session is still published.
                  }
                }
                @default {
                  Waiting for {{ answer.name }} to confirm.
                }
              }
            </p>
          }

          <div class="actions">
            @if (!item.own && row.status !== 'withdrawn' && canChange(row)) {
              @for (action of actions; track action.outcome) {
                @if (row.decision?.decision !== action.outcome) {
                  <button
                    [matButton]="action.outcome === 'accepted' ? 'filled' : 'outlined'"
                    type="button"
                    [disabled]="!!busy()"
                    (click)="decide(row, action.outcome)"
                  >
                    {{ action.label }}
                  </button>
                }
              }
            }
            @if (!item.own && row.decision && !row.decision.emailedAt && canChange(row)) {
              <button mat-button type="button" [disabled]="!!busy()" (click)="decide(row, null)">
                Move back to undecided
              </button>
            }
            @if (busy() === row.key) {
              <span role="status">Saving…</span>
            }
            @if (session(row); as session) {
              <a mat-button [routerLink]="['/admin/sessions', session, 'edit']" [state]="returnTo"
                >Open session</a
              >
            }
            @if (row.decision?.decision === 'accepted') {
              @for (speaker of speakers(row); track speaker.$key) {
                <a
                  mat-button
                  [routerLink]="['/admin/speakers', speaker.$key, 'edit']"
                  [state]="returnTo"
                  >Open {{ speaker.name }}</a
                >
              }
            }
          </div>
        </article>
      } @empty {
        <p class="muted" role="status">{{ emptyText() }}</p>
      }
    }
  `,
  styles: `
    .filters {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
      margin-bottom: 16px;
    }
    .segmented {
      display: inline-flex;
      flex-wrap: wrap;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 20px;
      overflow: hidden;
    }
    .segmented button {
      padding: 8px 16px;
      border: 0;
      background: transparent;
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-label-large);
      cursor: pointer;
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
    .comment {
      overflow-wrap: anywhere;
    }
    .reviews {
      margin: 0 0 16px;
      padding-left: 20px;
    }
    .comment {
      max-width: 75ch;
      margin: 0 0 8px;
      white-space: pre-line;
    }
    summary {
      cursor: pointer;
      margin-bottom: 12px;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .actions button {
      margin: 0;
    }
  `,
  imports: [CopyButtonComponent, DatePipe, MatButtonModule, ProposalDetailsComponent, RouterLink],
  providers: [ProposalData],
})
export class ProposalResultsComponent {
  readonly returnTo = { returnTo: '/admin/proposals/results' };
  private ds = inject(DataService);
  private auth = inject(AuthService);
  data = inject(ProposalData);
  readonly filters = FILTERS;
  readonly actions = ACTIONS;
  readonly tally = tally;
  readonly recommendationLabel = recommendationLabel;

  reviews = objectResource<Reviews>(() => this.ds.ref('proposalReviews'), { initialValue: {} });
  private results = computed(() => reviewResults(this.reviews()));

  private items = computed(() =>
    this.data
      .rows()
      .map((row) => {
        const own = isOwnProposal(this.auth.email(), row.submitter.email, row.proposal);
        // Its place in the order would say what the hidden reviews do, so it counts as unreviewed.
        const reviews: ReviewResult[] = own ? [] : (this.results()[row.key] ?? []);
        return { row, own, reviews };
      })
      .sort((a, b) => compareResults(a.reviews, b.reviews)),
  );
  filter = signal<Filter>('undecided');
  visible = computed(() =>
    this.items().filter(({ row }) => this.filter() === 'all' || row.status === this.filter()),
  );
  emails = computed(() => emailList(this.visible().map(({ row }) => row.submitter.email)));
  emptyText = computed(() => FILTERS.find((option) => option.value === this.filter())?.empty);
  unreviewed = computed(() => {
    const mine = this.reviews()[this.auth.uid()] ?? {};
    return this.items().filter(
      ({ row, own }) => row.status === 'undecided' && !own && !mine[row.key],
    ).length;
  });
  /** Decisions nobody has been emailed about. */
  unsent = computed(
    () =>
      this.data
        .rows()
        .filter((row) => row.status !== 'withdrawn' && row.decision && !row.decision.emailedAt)
        .length,
  );

  /** The key of the Proposal being saved. */
  busy = signal('');
  error = signal('');

  count(filter: Filter) {
    return this.items().filter(({ row }) => filter === 'all' || row.status === filter).length;
  }

  canChange = (row: ProposalRow) => canChangeDecision(row.decision);

  doneLabel(row: ProposalRow) {
    return ACTIONS.find((action) => action.outcome === row.decision?.decision)?.done;
  }

  editedSince(row: ProposalRow) {
    return (row.proposal.updatedAt ?? 0) > (row.decision?.at ?? Infinity);
  }

  /** The session made from an accepted Proposal, while it still exists. */
  session(row: ProposalRow): string | undefined {
    return this.sessionOf(row)?.$key;
  }

  published(row: ProposalRow) {
    return !!this.sessionOf(row)?.published;
  }

  private sessionOf(row: ProposalRow) {
    const key = row.decision?.session;
    return key ? this.ds.schedule().find((session) => session.$key === key) : undefined;
  }

  speakers(row: ProposalRow) {
    return Object.values(row.decision?.speakers ?? {})
      .map((key) => this.ds.speaker(key))
      .filter(Boolean);
  }

  /** What each speaker of an accepted Proposal answered, once they've been emailed. */
  answers(row: ProposalRow) {
    const responses = this.data.responses()[row.decision?.session] ?? {};
    return Object.entries(responses)
      .filter(([, response]) => response.notifiedAt)
      .map(([speaker, { status }]) => ({
        speaker,
        status,
        name: this.ds.speaker(speaker)?.name ?? 'A speaker',
      }));
  }

  async decide(row: ProposalRow, outcome: Outcome | null) {
    if (this.busy()) return;
    if (
      row.decision?.decision === 'accepted' &&
      this.session(row) &&
      !confirm(
        `Take back accepting "${row.proposal.title}"? Its unpublished session is deleted, with any changes made to it.`,
      )
    ) {
      return;
    }
    this.busy.set(row.key);
    this.error.set('');
    try {
      await this.data.decide(row, outcome);
    } catch (error) {
      console.error('Error saving a decision', error);
      this.error.set(`Couldn't save "${row.proposal.title}": ${error.message ?? error}`);
    } finally {
      this.busy.set('');
    }
  }
}
