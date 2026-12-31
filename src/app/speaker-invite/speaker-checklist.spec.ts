import type { Session, Speaker } from '../shared/data.service';
import { eventUtcOffset } from '../shared/event-data';
import {
  ChecklistContext,
  confirmationMatches,
  organizerTodos,
  speakerChecklist,
  TimeConfirmations,
  timeConfirmationDue,
  titleDone,
} from './speaker-checklist';

const names: Record<string, string> = { jane: 'Jane Doe', alex: 'Alex Kim' };
const nameOf = (key: string) => names[key];

const context = (overrides: Partial<ChecklistContext> = {}): ChecklistContext => ({
  showSchedule: false,
  confirmations: {},
  nameOf,
  ...overrides,
});

/** Jane, just invited: a name and a placeholder session, nothing else. */
const invited: Speaker = { $key: 'jane', name: 'Jane Doe' };
const placeholder: Session = {
  $key: 's1',
  title: "Jane Doe's session",
  speakers: { a: 'jane' },
};

const complete: Speaker = {
  $key: 'jane',
  name: 'Jane Doe',
  bio: 'Builds things.',
  imageUrl: 'https://example.com/jane.jpg',
  linkedin: 'https://linkedin.com/in/jane',
};

/** A written, published, scheduled session. */
const scheduled: Session = {
  $key: 's1',
  title: 'Signals in practice',
  description: 'How we moved to signals.',
  speakers: { a: 'jane' },
  published: true,
  startTime: '2026-10-08T10:00',
  room: 'Room A',
  blocks: 1,
};

const slot = { startTime: '2026-10-08T10:00', room: 'Room A', blocks: 1 };
const confirmed = (speaker: string, values = slot): TimeConfirmations => ({
  s1: { [speaker]: { ...values, at: 1, via: 'speaker' } },
});

const ids = (items: { id: string }[]) => items.map((item) => item.id);

describe('speakerChecklist', () => {
  it('lists everything an invited speaker still has to do, with their name already done', () => {
    const list = speakerChecklist(invited, [placeholder], context());
    expect(ids(list.open)).toEqual(['photo', 'bio', 'links', 'title-s1', 'description-s1']);
    expect(list.profile.find((item) => item.id === 'name').done).toBe(true);
    expect(list.done).toBe(1);
    expect(list.total).toBe(6);
    expect(list.ready).toBe(false);
  });

  it('is ready once the profile and session are written, before the schedule is shown', () => {
    const list = speakerChecklist(complete, [scheduled], context());
    expect(list.open).toEqual([]);
    expect(list.ready).toBe(true);
    expect(list.sessions[0].confirmationDue).toBe(false);
  });

  it('counts any one link as enough', () => {
    for (const link of ['website', 'linkedin', 'twitter', 'bluesky', 'mastodon']) {
      const speaker = { ...complete, linkedin: undefined, [link]: 'someone' };
      const list = speakerChecklist(speaker, [], context());
      expect(list.profile.find((item) => item.id === 'links').done).toBe(true);
    }
    const none = speakerChecklist({ ...complete, linkedin: '  ' }, [], context());
    expect(none.profile.find((item) => item.id === 'links').done).toBe(false);
  });

  it("doesn't count the slides link against ready", () => {
    const list = speakerChecklist(complete, [scheduled], context());
    expect(ids(list.sessions[0].later)).toEqual(['slides-s1']);
    expect(list.sessions[0].later[0]).toMatchObject({ kind: 'later', done: false });
    expect(ids(list.required)).not.toContain('slides-s1');
    expect(list.ready).toBe(true);
  });

  it('asks for a time confirmation once the schedule is shown', () => {
    const list = speakerChecklist(complete, [scheduled], context({ showSchedule: true }));
    expect(list.sessions[0].confirmationDue).toBe(true);
    expect(list.sessions[0].confirmation).toBe('missing');
    expect(ids(list.open)).toEqual(['time-s1']);
    expect(list.ready).toBe(false);
  });

  it('is ready again once the time is confirmed', () => {
    const list = speakerChecklist(
      complete,
      [scheduled],
      context({ showSchedule: true, confirmations: confirmed('jane') }),
    );
    expect(list.sessions[0].confirmation).toBe('confirmed');
    expect(list.ready).toBe(true);
  });

  it('asks again, saying why, once the time changes', () => {
    const list = speakerChecklist(
      complete,
      [{ ...scheduled, startTime: '2026-10-08T11:00' }],
      context({ showSchedule: true, confirmations: confirmed('jane') }),
    );
    expect(list.sessions[0].confirmation).toBe('changed');
    expect(list.open[0]).toMatchObject({
      id: 'time-s1',
      todo: 'Confirm new time',
      hint: 'Your time changed since you confirmed it.',
    });
  });

  describe('a co-presented session', () => {
    const shared: Session = { ...scheduled, speakers: { a: 'jane', b: 'alex' } };

    it('counts the shared title and description for both presenters', () => {
      const jane = speakerChecklist(complete, [shared], context());
      const alex = speakerChecklist(
        { ...complete, $key: 'alex', name: 'Alex Kim' },
        [shared],
        context(),
      );
      expect(jane.ready).toBe(true);
      expect(alex.ready).toBe(true);
    });

    it("treats either presenter's placeholder title as unwritten", () => {
      expect(titleDone({ ...shared, title: "Alex Kim's session" }, nameOf)).toBe(false);
    });

    it('needs each presenter to confirm for themselves, and shows the others', () => {
      const list = speakerChecklist(
        complete,
        [shared],
        context({ showSchedule: true, confirmations: confirmed('alex') }),
      );
      expect(list.sessions[0].confirmation).toBe('missing');
      expect(list.sessions[0].coPresenters).toEqual([
        { key: 'alex', name: 'Alex Kim', state: 'confirmed' },
      ]);
    });
  });
});

describe('timeConfirmationDue', () => {
  it('needs the schedule shown, and a published session with a time and a room', () => {
    expect(timeConfirmationDue(scheduled, true)).toBe(true);
    expect(timeConfirmationDue(scheduled, false)).toBe(false);
    expect(timeConfirmationDue({ ...scheduled, published: false }, true)).toBe(false);
    expect(timeConfirmationDue({ ...scheduled, startTime: undefined }, true)).toBe(false);
    expect(timeConfirmationDue({ ...scheduled, room: '' }, true)).toBe(false);
  });
});

describe('confirmationMatches', () => {
  it('holds while the start time, room and length are what was confirmed', () => {
    expect(confirmationMatches(slot, scheduled)).toBe(true);
  });

  it('compares start times as instants, whether or not they were saved with an offset', () => {
    expect(
      confirmationMatches(
        { ...slot, startTime: `2026-10-08T10:00:00${eventUtcOffset()}` },
        scheduled,
      ),
    ).toBe(true);
  });

  it('treats an older length saved as text, or no length, as the same length', () => {
    expect(confirmationMatches(slot, { ...scheduled, blocks: '1' as unknown as number })).toBe(
      true,
    );
    expect(confirmationMatches(slot, { ...scheduled, blocks: undefined })).toBe(true);
  });

  it('stops holding when the start time, room or length changes', () => {
    expect(confirmationMatches(slot, { ...scheduled, startTime: '2026-10-08T10:30' })).toBe(false);
    expect(confirmationMatches(slot, { ...scheduled, room: 'Room B' })).toBe(false);
    expect(confirmationMatches(slot, { ...scheduled, blocks: 2 })).toBe(false);
  });

  it("doesn't hold without a confirmation", () => {
    expect(confirmationMatches(undefined, scheduled)).toBe(false);
  });
});

describe('organizerTodos', () => {
  it('asks for a speaker link, then for it to be emailed, then for publishing', () => {
    expect(organizerTodos(complete, undefined)).toEqual(['Create speaker link', 'Publish speaker']);
    expect(organizerTodos(complete, { speaker: 'jane', name: 'Jane', email: 'j@x' })).toEqual([
      'Email speaker link',
      'Publish speaker',
    ]);
    expect(
      organizerTodos(
        { ...complete, published: true },
        { speaker: 'jane', name: 'Jane', email: 'j@x', emailedAt: 1 },
      ),
    ).toEqual([]);
  });
});
