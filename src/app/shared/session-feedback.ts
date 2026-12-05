import { Feedback, Session } from './data.service';
import { withOffset } from './event-data';

/** The three star ratings an attendee can give a session, each 1 to 5. */
export const RATINGS = ['speaker', 'content', 'recommendation'] as const;
export type Rating = (typeof RATINGS)[number];

/** One attendee's review of one session. A rating they skipped or cleared is 0. */
export interface Review extends Record<Rating, number> {
  uid: string;
  comment: string;
}

export interface FeedbackSummary {
  /** Every review with at least one star rating or a comment. */
  reviews: Review[];
  /** The average of each rating over the attendees who gave it, or null when no one did. */
  averages: Record<Rating, number | null>;
}

/** Feedback as stored at devfest<year>/feedback: by attendee, then by session. */
export type FeedbackByUser = Record<string, Record<string, Partial<Feedback> | null> | null>;

const stars = (value: unknown) =>
  typeof value === 'number' && value >= 1 && value <= 5 ? value : 0;

/**
 * Each session's reviews and average ratings, by session key. A rating of 0 means the attendee
 * skipped or cleared it, so it's left out of that average rather than counted as a low score, and
 * a review they emptied completely isn't counted at all.
 */
export function summarizeFeedback(
  feedback: FeedbackByUser | null | undefined,
): Map<string, FeedbackSummary> {
  const reviews = new Map<string, Review[]>();
  for (const [uid, sessions] of Object.entries(feedback ?? {})) {
    for (const [session, given] of Object.entries(sessions ?? {})) {
      const review: Review = {
        uid,
        speaker: stars(given?.speaker),
        content: stars(given?.content),
        recommendation: stars(given?.recommendation),
        comment: typeof given?.comment === 'string' ? given.comment.trim() : '',
      };
      if (!review.comment && RATINGS.every((rating) => !review[rating])) continue;
      reviews.set(session, [...(reviews.get(session) ?? []), review]);
    }
  }

  const summaries = new Map<string, FeedbackSummary>();
  for (const [session, list] of reviews) {
    const average = (rating: Rating) => {
      const given = list.map((review) => review[rating]).filter((value) => value > 0);
      return given.length ? given.reduce((sum, value) => sum + value, 0) / given.length : null;
    };
    summaries.set(session, {
      reviews: list,
      averages: {
        speaker: average('speaker'),
        content: average('content'),
        recommendation: average('recommendation'),
      },
    });
  }
  return summaries;
}

/**
 * Whether attendees can review a session: from the moment it starts, with no end. A session with
 * no start time can't be reviewed, and neither can one with no speakers (registration, lunch),
 * since there's no talk to rate.
 */
export function reviewsOpen(
  session: Pick<Session, 'startTime' | 'speakers'> | undefined,
  now: number,
) {
  const start = session?.startTime ? Date.parse(withOffset(session.startTime)) : NaN;
  const hasSpeakers = Object.values(session?.speakers ?? {}).some((speaker) => !!speaker);
  return hasSpeakers && now >= start;
}
