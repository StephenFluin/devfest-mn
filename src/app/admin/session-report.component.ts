import { Component, computed, inject } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { AuthService } from '../realtime-data/auth.service';
import { objectResource } from '../realtime-data/firebase';
import { DataService } from '../shared/data.service';
import { environment } from '../../environments/environment';
import { FeedbackByUser, RATINGS, summarizeFeedback } from '../shared/session-feedback';

@Component({
  templateUrl: 'session-report.component.html',
  imports: [DecimalPipe],
})
export class SessionReportComponent {
  auth = inject(AuthService);
  year = environment.year;

  private ds = inject(DataService);

  // Feedback is admin-only, so wait for an admin before asking.
  private feedback = objectResource<FeedbackByUser>(
    () => (this.auth.isAdmin() ? this.ds.ref('feedback') : undefined),
    { initialValue: {} },
  );

  /** Sessions with speakers (breaks and registration aren't rated), best rated first. */
  rated = computed(() => {
    const summaries = summarizeFeedback(this.feedback());
    const speakerName = new Map(this.ds.speakers().map((speaker) => [speaker.$key, speaker.name]));
    return this.ds
      .schedule()
      .map((session) => {
        const summary = summaries.get(session.$key);
        const averages = summary?.averages ?? {
          speaker: null,
          content: null,
          recommendation: null,
        };
        const ratingsCount = summary?.reviews.length ?? 0;
        return {
          name: session.title,
          // Some speaker lists have gaps, or point at speakers who were since deleted.
          speakers: Object.values(session.speakers ?? {})
            .map((key) => speakerName.get(key))
            .filter((name) => !!name),
          ratingsCount,
          ...averages,
          // A few extra reviews count for a little, so one 5-star review doesn't top the list.
          totalScore:
            RATINGS.reduce((sum, rating) => sum + (averages[rating] ?? 0), 0) + ratingsCount / 5,
        };
      })
      .filter((session) => session.speakers.length > 0)
      .sort((a, b) => b.totalScore - a.totalScore);
  });
}
