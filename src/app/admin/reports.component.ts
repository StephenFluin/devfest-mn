import { Component, computed, inject } from '@angular/core';

import { DataService } from '../shared/data.service';
import { objectResource } from '../realtime-data/firebase';
import { FeedbackByUser, Review, summarizeFeedback } from '../shared/session-feedback';

import { AuthService } from '../realtime-data/auth.service';
import { DecimalPipe } from '@angular/common';

interface SessionReport {
  key: string;
  title: string;
  startTime: string;
  numReviews: number;
  avgSpeaker: number | null;
  avgContent: number | null;
  avgRecommendation: number | null;
  feedback: Review[];
}

@Component({
  template: `
    @if (auth.isAdmin()) {
      <div class="page-header">
        <div>
          <h2>Session feedback</h2>
          <p class="muted">
            Every rating and comment attendees left, by session, in schedule order. Ratings are out
            of 5.
          </p>
        </div>
      </div>
      @for (session of sessions(); track session.key) {
        <section class="card" [attr.aria-labelledby]="'fb-' + session.key">
          <div class="session-head">
            <h3 [id]="'fb-' + session.key">{{ session.title }}</h3>
            <span class="muted"
              >{{ session.numReviews }} {{ session.numReviews === 1 ? 'review' : 'reviews' }}</span
            >
          </div>
          @if (session.numReviews > 0) {
            <div class="scores">
              <div class="tile">
                <span class="label">Speaker</span
                ><span class="value">{{ (session.avgSpeaker | number: '1.1-1') ?? '–' }}</span>
              </div>
              <div class="tile">
                <span class="label">Content</span
                ><span class="value">{{ (session.avgContent | number: '1.1-1') ?? '–' }}</span>
              </div>
              <div class="tile">
                <span class="label">Recommend</span
                ><span class="value">{{
                  (session.avgRecommendation | number: '1.1-1') ?? '–'
                }}</span>
              </div>
            </div>
            <div class="table-wrap">
              <table class="data">
                <thead>
                  <tr>
                    <th scope="col">Speaker</th>
                    <th scope="col">Content</th>
                    <th scope="col">Recommend</th>
                    <th scope="col" class="text">Comment</th>
                  </tr>
                </thead>
                <tbody>
                  @for (fb of session.feedback; track fb.uid) {
                    <tr>
                      <td>{{ fb.speaker || '–' }}</td>
                      <td>{{ fb.content || '–' }}</td>
                      <td>{{ fb.recommendation || '–' }}</td>
                      <td class="text" [title]="'From user ' + fb.uid">{{ fb.comment }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="muted">No reviews yet.</p>
          }
        </section>
      } @empty {
        <p class="muted">No sessions yet.</p>
      }
    }
  `,
  styles: `
    .session-head {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 16px;
      align-items: baseline;
      justify-content: space-between;
      margin-bottom: 12px;
    }
    .session-head h3 {
      margin: 0;
    }
    .scores {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 160px));
      gap: 12px;
      margin-bottom: 16px;
    }
    .scores .value {
      font: var(--mat-sys-headline-medium);
      font-weight: 600;
    }
    .data .text {
      min-width: 240px;
    }
  `,
  imports: [DecimalPipe],
})
export class ReportsComponent {
  auth = inject(AuthService);
  ds = inject(DataService);
  // Feedback is admin-only, so wait for an admin before asking.
  private feedback = objectResource<FeedbackByUser>(
    () => (this.auth.isAdmin() ? this.ds.ref('feedback') : undefined),
    { initialValue: {} },
  );

  sessions = computed<SessionReport[]>(() => {
    const summaries = summarizeFeedback(this.feedback());
    return this.ds
      .schedule()
      .map((session) => {
        const summary = summaries.get(session.$key);
        return {
          key: session.$key,
          title: session.title || 'Untitled Session',
          startTime: session.startTime || '',
          numReviews: summary?.reviews.length ?? 0,
          avgSpeaker: summary?.averages.speaker ?? null,
          avgContent: summary?.averages.content ?? null,
          avgRecommendation: summary?.averages.recommendation ?? null,
          feedback: summary?.reviews ?? [],
        };
      })
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  });
}
