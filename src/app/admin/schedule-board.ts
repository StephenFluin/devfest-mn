import { Session, spansSchedule } from '../shared/data.service';
import { sessionEnd } from '../shared/event-data';

// What the admin's drag-and-drop schedule shows, and what a drop changes. Rows are start times and
// columns are rooms.

/** A place on the board. Sessions for everyone have a time but no column, so no room here. */
export interface Slot {
  /** Wall-clock time in Minneapolis, as HH:MM. */
  time: string;
  room?: string;
}

/** One session's new time and room. Null clears them, which takes it off the schedule. */
export interface Move {
  key: string;
  startTime: string | null;
  room: string | null;
}

export interface BoardCell {
  room: string;
  /** Normally one. More than one is a clash, since the public schedule has space for one. */
  sessions: Session[];
  /** A longer session that started earlier in this room and is still going. */
  continuing?: Session;
}

export interface BoardRow {
  time: string;
  /** Sessions for everyone, such as lunch, which take the whole row. */
  spanning: Session[];
  cells: BoardCell[];
}

/** The wall-clock part of a stored start time, e.g. 2027-12-04T13:40-06:00 is 13:40. */
export const clockTime = (session: Session) => session.startTime?.slice(11, 16) || undefined;

/** Whether the schedule has a place for it: a time, and a room unless it's for everyone. */
export const isPlaced = (session: Session) =>
  !!clockTime(session) && (spansSchedule(session) || !!session.room);

const startOf = (session: Session) => Date.parse(session.startTime);

/** Rows for every time in use and any extra times, so there are empty slots to drop into. */
export function boardRows(sessions: Session[], rooms: string[], extraTimes: string[]): BoardRow[] {
  const placed = sessions.filter(isPlaced);
  const times = new Set([...extraTimes, ...placed.map(clockTime)]);
  return [...times].sort().map((time) => {
    const now = placed.filter((session) => clockTime(session) === time);
    const spanning = now.filter(spansSchedule);
    return {
      time,
      spanning,
      cells: rooms.map((room) => {
        const inRoom = placed.filter((other) => !spansSchedule(other) && other.room === room);
        const here = inRoom.filter((session) => clockTime(session) === time);
        // Only ones meant to run longer than an hour: others overlap a row by being in another
        // room's rhythm, and are easy enough to see.
        const continuing = inRoom.find((session) => {
          const start = clockTime(session);
          if (here.length || spanning.length || Number(session.blocks || 1) < 2) return false;
          const end = sessionEnd(session, placed, 0);
          const at = Date.parse(
            `${session.startTime.slice(0, 11)}${time}${session.startTime.slice(16)}`,
          );
          return start < time && !!end && at < end.getTime();
        });
        return { room, sessions: here, ...(continuing && { continuing }) };
      }),
    };
  });
}

/**
 * What changes when a session is dropped on a slot, or off the schedule (null). Dropping a talk on
 * one other talk swaps them, so neither is lost. `startTimeAt` turns a time into a stored start time.
 */
export function planMove(
  session: Session,
  to: Slot | null,
  sessions: Session[],
  startTimeAt: (time: string) => string,
): Move[] {
  const move = (item: Session, slot: Slot | null): Move => ({
    key: item.$key,
    startTime: slot ? startTimeAt(slot.time) : null,
    // A session for everyone keeps its room, which is only where it happens (the Foyer, say).
    room: spansSchedule(item) ? (item.room ?? null) : (slot?.room ?? null),
  });
  const moves = [move(session, to)];
  if (to && !spansSchedule(session)) {
    const there = sessions.filter(
      (other) =>
        other.$key !== session.$key &&
        !spansSchedule(other) &&
        clockTime(other) === to.time &&
        other.room === to.room,
    );
    const from = isPlaced(session) ? { time: clockTime(session), room: session.room } : null;
    const same = from?.time === to.time && from?.room === to.room;
    if (there.length === 1 && !same) moves.push(move(there[0], from));
  }
  return moves.filter((item) => {
    const before = sessions.find((other) => other.$key === item.key);
    return (
      (before?.startTime ?? null) !== item.startTime ||
      (before?.room || null) !== (item.room || null)
    );
  });
}

/** What's wrong with where a session is, in words for its card. */
export function slotProblems(
  session: Session,
  sessions: Session[],
  nameOf: (speaker: string) => string | undefined,
  eventDate: string,
): string[] {
  if (!isPlaced(session)) return [];
  const problems: string[] = [];
  const placed = sessions.filter(isPlaced);
  const others = placed.filter((other) => other.$key !== session.$key);
  if (!session.startTime.startsWith(eventDate)) problems.push('Set for a day other than the event');
  const sameTime = others.filter((other) => clockTime(other) === clockTime(session));
  if (!spansSchedule(session)) {
    if (sameTime.some((other) => !spansSchedule(other) && other.room === session.room)) {
      problems.push('Shares its slot, so the public schedule shows only one');
    }
    if (sameTime.some(spansSchedule)) {
      problems.push('Hidden on the public schedule by the session for everyone');
    }
  } else if (sameTime.some(spansSchedule)) {
    problems.push('Another session for everyone starts at this time');
  }
  const speakers = Object.values(session.speakers ?? {});
  const end = sessionEnd(session, placed, 0)?.getTime();
  for (const other of others) {
    const both = Object.values(other.speakers ?? {}).filter((key) => speakers.includes(key));
    if (!both.length) continue;
    const overlaps =
      startOf(other) < end && startOf(session) < sessionEnd(other, placed, 0)?.getTime();
    if (overlaps) {
      const names = both.map((key) => nameOf(key) ?? 'A speaker').join(' and ');
      problems.push(`${names} also in “${other.title || 'Untitled'}” then`);
    }
  }
  return problems;
}
