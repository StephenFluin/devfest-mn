import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { remove, serverTimestamp, set } from 'firebase/database';

import { AuthService } from '../realtime-data/auth.service';
import { objectResource } from '../realtime-data/firebase';
import { DataService } from '../shared/data.service';
import {
  isOwnProposal,
  MAX_REVIEW_COMMENT,
  ProposalRow,
  rankAt,
  Recommendation,
  RECOMMENDATIONS,
  Review,
} from '../shared/proposals';
import { ProposalData } from './proposal-data.service';
import { ProposalDetailsComponent } from './proposal-details.component';

interface Reviewed {
  row: ProposalRow;
  review: Review;
}

/**
 * My review: where each Admin recommends accepting or rejecting Proposals, and ranks the ones they'd
 * accept or might, before anyone sees the Results. It shows only their own opinions, so they're
 * formed independently, and changes nothing by itself.
 *
 * Hiding who submitted a Proposal while reviewing, to reduce bias, was considered. Speakers are a big
 * draw for the conference, though, so a talk can't be fully decoupled from who's giving it, and
 * reviewers see both.
 */
@Component({
  template: `
    <div class="page-header">
      <div>
        <h2>My review</h2>
        <p class="muted">
          What you think of each proposal. Only you see this page; your recommendations, rankings,
          and comments appear with everyone's on the results page. Nothing here decides anything.
        </p>
      </div>
      <a mat-flat-button routerLink="/admin/proposals/results">View results</a>
    </div>

    @if (error(); as error) {
      <p class="error" role="alert">{{ error }}</p>
    }
    @if (data.failed() || reviews.failed()) {
      <p class="error" role="alert">
        Couldn't load the proposals. If this page is new, deploy the database rules (see the
        README).
      </p>
    } @else if (!data.loaded() || !reviews.loaded()) {
      <p class="muted" role="status">Loading proposals…</p>
    } @else {
      <h3>
        To review <span class="count">{{ toReview().length }}</span>
      </h3>
      @for (row of toReview(); track row.key) {
        <article class="card" [attr.aria-labelledby]="'proposal-' + row.key">
          <h4 class="title" [id]="'proposal-' + row.key">{{ row.proposal.title }}</h4>
          <app-proposal-details [row]="row" />
          <ng-container *ngTemplateOutlet="opinion; context: { row }" />
        </article>
      } @empty {
        <p class="muted" role="status">
          {{ open().length ? "You've reviewed everything." : 'No proposals to review yet.' }}
        </p>
      }
      @if (own()) {
        <p class="muted">
          {{ own() }} of your own {{ own() === 1 ? "proposals isn't" : "proposals aren't" }} listed.
          Other organizers review and decide on {{ own() === 1 ? 'it' : 'them' }}.
        </p>
      }

      @for (group of groups(); track group.value) {
        <div role="group" [attr.aria-labelledby]="'group-' + group.value">
          <h3 [id]="'group-' + group.value">
            {{ group.label }} <span class="count">{{ group.items.length }}</span>
          </h3>
          @if (group.ranked && group.items.length > 1) {
            <p class="muted">Drag to rank them, best first.</p>
          }
          <ol
            cdkDropList
            [cdkDropListDisabled]="!group.ranked"
            [class.unranked]="!group.ranked"
            (cdkDropListDropped)="drop(group.items, $event)"
          >
            @for (item of group.items; track item.row.key; let i = $index, last = $last) {
              <li cdkDrag cdkDragLockAxis="y" class="ranked">
                @if (group.ranked) {
                  <span class="handle" cdkDragHandle aria-hidden="true">⠿</span>
                  <span class="place">{{ i + 1 }}</span>
                }
                <details>
                  <summary>
                    <strong>{{ item.row.proposal.title }}</strong>
                    <span class="muted">{{ item.row.submitter.name }}</span>
                  </summary>
                  <app-proposal-details [row]="item.row" />
                  <ng-container
                    *ngTemplateOutlet="opinion; context: { row: item.row, review: item.review }"
                  />
                </details>
                @if (group.ranked) {
                  <span class="move">
                    <button
                      type="button"
                      [disabled]="i === 0"
                      [attr.aria-label]="'Move up: ' + item.row.proposal.title"
                      (click)="move(group.items, i, i - 1)"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      [disabled]="last"
                      [attr.aria-label]="'Move down: ' + item.row.proposal.title"
                      (click)="move(group.items, i, i + 1)"
                    >
                      ↓
                    </button>
                  </span>
                }
              </li>
            }
          </ol>
          @if (!group.items.length) {
            <p class="muted">None yet.</p>
          }
        </div>
      }
      @if (decided()) {
        <p class="muted">
          {{ decided() }} you reviewed {{ decided() === 1 ? 'is' : 'are' }} already decided, so
          {{ decided() === 1 ? "it's" : "they're" }} on the results page only.
        </p>
      }
    }

    <ng-template #opinion let-row="row" let-review="review">
      <label class="comment">
        Comment for the other organizers <span class="muted">(optional)</span>
        <textarea
          rows="2"
          [maxLength]="maxComment"
          [value]="comments()[row.key] ?? review?.comment ?? ''"
          (input)="setComment(row, $event)"
          (change)="review && saveComment(row, review)"
        ></textarea>
      </label>
      <div class="actions" role="group" aria-label="Your recommendation">
        @for (option of options; track option.value) {
          <button
            type="button"
            mat-stroked-button
            [class.chosen]="review?.recommendation === option.value"
            [attr.aria-pressed]="review?.recommendation === option.value"
            (click)="recommend(row, option.value, review)"
          >
            {{ option.label }}
          </button>
        }
        @if (review) {
          <button type="button" mat-button (click)="clear(row)">Clear my review</button>
        }
      </div>
    </ng-template>
  `,
  styles: `
    h3 {
      margin: 24px 0 8px;
    }
    .title {
      margin: 0 0 4px;
      font: var(--mat-sys-title-medium);
      overflow-wrap: anywhere;
    }
    .count {
      color: var(--mat-sys-on-surface-variant);
      font-weight: normal;
    }
    ol {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .ranked {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      margin: 0 0 8px;
      padding: 10px 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
    }
    .handle {
      cursor: grab;
      touch-action: none;
      padding: 0 4px;
      color: var(--mat-sys-on-surface-variant);
    }
    .place {
      min-width: 1.5em;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
    details {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    summary {
      cursor: pointer;
    }
    summary .muted {
      margin-left: 8px;
    }
    .move {
      display: flex;
      gap: 4px;
    }
    .move button {
      width: 32px;
      height: 32px;
      margin: 0;
      padding: 0;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 50%;
      background: transparent;
      color: var(--mat-sys-on-surface);
      cursor: pointer;
    }
    .move button:disabled {
      opacity: 0.35;
      cursor: default;
    }
    .cdk-drag-placeholder {
      opacity: 0.4;
    }
    .cdk-drag-preview {
      box-shadow: var(--mat-sys-level3);
    }
    .cdk-drop-list-dragging .ranked:not(.cdk-drag-placeholder),
    .cdk-drag-animating {
      transition: transform 200ms ease;
    }
    @media (prefers-reduced-motion: reduce) {
      .cdk-drop-list-dragging .ranked,
      .cdk-drag-animating {
        transition: none !important;
      }
    }
    .comment {
      display: block;
      max-width: 75ch;
      margin: 16px 0 12px;
    }
    .comment textarea {
      display: block;
      box-sizing: border-box;
      width: 100%;
      margin-top: 4px;
      padding: 8px;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 4px;
      background: transparent;
      color: inherit;
      font: inherit;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .actions button {
      margin: 0;
    }
    .actions .chosen {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
  `,
  imports: [
    CdkDrag,
    CdkDragHandle,
    CdkDropList,
    MatButtonModule,
    NgTemplateOutlet,
    ProposalDetailsComponent,
    RouterLink,
  ],
  providers: [ProposalData],
})
export class ProposalsComponent {
  private ds = inject(DataService);
  private auth = inject(AuthService);
  data = inject(ProposalData);
  readonly options = RECOMMENDATIONS;
  readonly maxComment = MAX_REVIEW_COMMENT;

  /** Only this Admin's own. */
  reviews = objectResource<Record<string, Review>>(
    () => (this.auth.uid() ? this.ds.ref(`proposalReviews/${this.auth.uid()}`) : undefined),
    { initialValue: {} },
  );
  /** Comments being typed, by Proposal. */
  comments = signal<Record<string, string>>({});
  error = signal('');

  private undecided = computed(() => this.data.rows().filter((row) => row.status === 'undecided'));
  private isOwn = (row: ProposalRow) =>
    isOwnProposal(this.auth.email(), row.submitter.email, row.proposal);
  own = computed(() => this.undecided().filter(this.isOwn).length);
  open = computed(() => this.undecided().filter((row) => !this.isOwn(row)));
  /** Oldest first, so nothing waits at the bottom while new ones arrive. */
  toReview = computed(() =>
    this.open()
      .filter((row) => !this.reviews()[row.key])
      .reverse(),
  );
  groups = computed(() =>
    RECOMMENDATIONS.map((option) => ({
      ...option,
      items: this.open()
        .map((row): Reviewed => ({ row, review: this.reviews()[row.key] }))
        .filter(({ review }) => review?.recommendation === option.value)
        .sort((a, b) => (a.review.rank ?? 0) - (b.review.rank ?? 0)),
    })),
  );
  decided = computed(
    () =>
      this.data
        .rows()
        .filter((row) => row.decision && row.status !== 'withdrawn' && this.reviews()[row.key])
        .length,
  );

  setComment(row: ProposalRow, event: Event) {
    const { value } = event.target as HTMLTextAreaElement;
    this.comments.update((comments) => ({ ...comments, [row.key]: value }));
  }

  recommend(row: ProposalRow, recommendation: Recommendation, review?: Review) {
    if (review?.recommendation === recommendation) return;
    // At the bottom of its new group, counting decided ones, which keep their place.
    const ranks = Object.values(this.reviews())
      .filter((other) => other.recommendation === recommendation)
      .map((other) => other.rank ?? 0)
      .sort((a, b) => a - b);
    const ranked = RECOMMENDATIONS.find(({ value }) => value === recommendation).ranked;
    void this.save(row, {
      recommendation,
      rank: ranked ? rankAt(ranks, ranks.length) : undefined,
      comment: this.comments()[row.key] ?? review?.comment,
    });
  }

  saveComment(row: ProposalRow, review: Review) {
    void this.save(row, { ...review, comment: this.comments()[row.key] });
  }

  drop(items: Reviewed[], event: CdkDragDrop<unknown>) {
    this.move(items, event.previousIndex, event.currentIndex);
  }

  move(items: Reviewed[], from: number, to: number) {
    if (from === to) return;
    const { row, review } = items[from];
    const ranks = items.filter((_, i) => i !== from).map((item) => item.review.rank ?? 0);
    void this.save(row, { ...review, rank: rankAt(ranks, to) });
  }

  async clear(row: ProposalRow) {
    this.error.set('');
    try {
      await remove(this.ref(row));
    } catch (error) {
      this.failed(row, error);
    }
  }

  private ref(row: ProposalRow) {
    return this.ds.ref(`proposalReviews/${this.auth.uid()}/${row.key}`);
  }

  private async save(
    row: ProposalRow,
    { recommendation, rank, comment }: Pick<Review, 'recommendation' | 'rank' | 'comment'>,
  ) {
    this.error.set('');
    try {
      await set(this.ref(row), {
        submitter: row.submitterKey,
        recommendation,
        rank: rank ?? null,
        comment: comment?.trim() || null,
        by: this.auth.email(),
        at: serverTimestamp(),
      });
      this.comments.update(({ [row.key]: _saved, ...others }) => others);
    } catch (error) {
      this.failed(row, error);
    }
  }

  private failed(row: ProposalRow, error: unknown) {
    console.error('Error saving a review', error);
    this.error.set(
      `Couldn't save your review of "${row.proposal.title}". Someone may have just decided on it; reload and try again.`,
    );
  }
}
