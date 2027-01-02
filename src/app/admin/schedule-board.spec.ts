import { Session } from '../shared/data.service';
import { boardRows, planMove, slotProblems } from './schedule-board';

const at = (time: string) => `2027-12-04T${time}-06:00`;
const talk = ($key: string, time?: string, room?: string, more: Partial<Session> = {}) =>
  ({
    $key,
    title: $key,
    track: 'People',
    room,
    startTime: time && at(time),
    ...more,
  }) as Session;
const rooms = ['A', 'B'];

describe('boardRows', () => {
  it('has a row per time, with empty slots, leaving out sessions without a place', () => {
    const rows = boardRows(
      [talk('one', '10:00', 'A'), talk('no room', '11:00'), talk('no time', undefined, 'B')],
      rooms,
      ['09:00'],
    );
    expect(rows.map((row) => row.time)).toEqual(['09:00', '10:00']);
    expect(rows[1].cells.map((cell) => cell.sessions.map((s) => s.$key))).toEqual([['one'], []]);
  });

  it('shows a long session carrying on, until the next one in its room', () => {
    const long = talk('long', '10:00', 'A', { blocks: 3 });
    const rows = boardRows([long, talk('next', '12:00', 'A')], rooms, ['11:00', '12:30']);
    expect(rows.map((row) => row.cells[0].continuing?.$key)).toEqual([
      undefined,
      'long',
      undefined,
      undefined,
    ]);
  });
});

describe('planMove', () => {
  const one = talk('one', '10:00', 'A');
  const two = talk('two', '11:00', 'B');
  const waiting = talk('waiting');
  const lunch = talk('lunch', '12:00', 'Foyer', { track: 'all' });
  const all = [one, two, waiting, lunch];

  it('moves into an empty slot', () => {
    expect(planMove(waiting, { time: '11:00', room: 'A' }, all, at)).toEqual([
      { key: 'waiting', startTime: at('11:00'), room: 'A' },
    ]);
  });

  it('swaps with the talk already there', () => {
    expect(planMove(one, { time: '11:00', room: 'B' }, all, at)).toEqual([
      { key: 'one', startTime: at('11:00'), room: 'B' },
      { key: 'two', startTime: at('10:00'), room: 'A' },
    ]);
    // From the available list, the other one goes there instead.
    expect(planMove(waiting, { time: '11:00', room: 'B' }, all, at)[1]).toEqual({
      key: 'two',
      startTime: null,
      room: null,
    });
  });

  it('moves a session for everyone to another time, keeping its place', () => {
    expect(planMove(lunch, { time: '11:00', room: 'B' }, all, at)).toEqual([
      { key: 'lunch', startTime: at('11:00'), room: 'Foyer' },
    ]);
  });

  it('takes a session off the schedule, and does nothing when dropped where it was', () => {
    expect(planMove(one, null, all, at)).toEqual([{ key: 'one', startTime: null, room: null }]);
    expect(planMove(one, { time: '10:00', room: 'A' }, all, at)).toEqual([]);
    expect(planMove(waiting, null, all, at)).toEqual([]);
  });
});

describe('slotProblems', () => {
  const problems = (session: Session, others: Session[]) =>
    slotProblems(session, [session, ...others], () => 'Ada', '2027-12-04');

  it('finds a speaker in two places at once, but not back to back', () => {
    const speakers = { a: 'ada' };
    const first = talk('first', '10:00', 'A', { speakers, blocks: 2 });
    expect(problems(first, [talk('second', '11:00', 'B', { speakers })])).toEqual([
      'Ada also in “second” then',
    ]);
    expect(problems(first, [talk('second', '12:00', 'B', { speakers })])).toEqual([]);
  });

  it('finds sessions the public schedule would hide', () => {
    const one = talk('one', '10:00', 'A');
    expect(problems(one, [talk('two', '10:00', 'A')])).toHaveLength(1);
    expect(problems(one, [talk('two', '10:00', 'B')])).toEqual([]);
    expect(problems(one, [talk('lunch', '10:00', undefined, { track: 'all' })])).toHaveLength(1);
  });

  it('finds sessions left on another day', () => {
    expect(
      problems({ ...talk('old', '10:00', 'A'), startTime: '2027-12-11T10:00-06:00' }, []),
    ).toHaveLength(1);
  });
});
