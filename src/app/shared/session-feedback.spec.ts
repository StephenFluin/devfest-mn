import { describe, expect, it } from 'vitest';
import { reviewsOpen, summarizeFeedback } from './session-feedback';

describe('summarizeFeedback', () => {
  it('averages each rating over the attendees who gave it', () => {
    const summary = summarizeFeedback({
      ada: { talk: { speaker: 5, content: 4, recommendation: 5, comment: ' Loved it ' } },
      bob: { talk: { speaker: 2, content: 3, recommendation: 0, comment: '' } },
    }).get('talk');

    expect(summary.reviews.length).toBe(2);
    expect(summary.averages).toEqual({ speaker: 3.5, content: 3.5, recommendation: 5 });
    expect(summary.reviews[0]).toEqual({
      uid: 'ada',
      speaker: 5,
      content: 4,
      recommendation: 5,
      comment: 'Loved it',
    });
  });

  it("doesn't count a cleared rating as a low score", () => {
    const { averages } = summarizeFeedback({
      ada: { talk: { speaker: 4 } },
      bob: { talk: { speaker: 0, content: 5 } },
    }).get('talk');

    expect(averages).toEqual({ speaker: 4, content: 5, recommendation: null });
  });

  it('keeps a comment with no ratings, without inventing averages', () => {
    const summary = summarizeFeedback({ ada: { talk: { comment: 'Room was cold' } } }).get('talk');

    expect(summary.reviews.length).toBe(1);
    expect(summary.averages).toEqual({ speaker: null, content: null, recommendation: null });
  });

  it('leaves out reviews that were emptied, and sessions with none', () => {
    const summaries = summarizeFeedback({
      ada: { talk: { speaker: 0, content: 0, recommendation: 0, comment: '  ' }, other: null },
      bob: null,
    });

    expect(summaries.size).toBe(0);
    expect(summarizeFeedback(null).size).toBe(0);
  });

  it('groups reviews by session across attendees', () => {
    const summaries = summarizeFeedback({
      ada: { keynote: { speaker: 5 }, talk: { speaker: 3 } },
      bob: { keynote: { speaker: 4 } },
    });

    expect(summaries.get('keynote').reviews.map((review) => review.uid)).toEqual(['ada', 'bob']);
    expect(summaries.get('keynote').averages.speaker).toBe(4.5);
    expect(summaries.get('talk').averages.speaker).toBe(3);
  });
});

describe('reviewsOpen', () => {
  const talk = { startTime: '2026-12-05T10:00:00-06:00', speakers: { a: 'ada' } };
  const start = Date.parse(talk.startTime);

  it('opens the moment the session starts and stays open', () => {
    expect(reviewsOpen(talk, start - 1)).toBe(false);
    expect(reviewsOpen(talk, start)).toBe(true);
    expect(reviewsOpen(talk, start + 30 * 86_400_000)).toBe(true);
  });

  it('interprets zoneless start times in Minneapolis time regardless of local timezone', () => {
    const zoneless = { startTime: '2026-12-05T10:00', speakers: talk.speakers };
    expect(reviewsOpen(zoneless, start - 1)).toBe(false);
    expect(reviewsOpen(zoneless, start)).toBe(true);
  });

  it('stays closed for a session with no usable start time', () => {
    expect(reviewsOpen({ speakers: talk.speakers }, start)).toBe(false);
    expect(reviewsOpen({ ...talk, startTime: 'soon' }, start)).toBe(false);
    expect(reviewsOpen(undefined, start)).toBe(false);
  });

  it('stays closed for a session with no speakers, like lunch', () => {
    expect(reviewsOpen({ startTime: talk.startTime }, start)).toBe(false);
    expect(reviewsOpen({ startTime: talk.startTime, speakers: {} }, start)).toBe(false);
  });
});
