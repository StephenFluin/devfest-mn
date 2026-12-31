import type { Session } from '../shared/data.service';
import type { UntypedJson } from '../shared/untyped-json';

export interface Schedule {
  startTimes: string[];
  /** Start time → room (or "all") → session, or 'placeholder' for an open slot. */
  gridData: UntypedJson;
  rooms: string[];
}

/**
 * How many talks on the schedule are in a track, going by each session's track as stored, so a
 * track changed in the admin moves the talk too. Only sessions the grid shows count: ones in a
 * room it has a column for, or spanning every room.
 */
export function countTalksInTrack({ startTimes, rooms, gridData }: Schedule, track: string) {
  let count = 0;
  for (const time of startTimes) {
    for (const [room, session] of Object.entries<Session | 'placeholder'>(gridData[time] ?? {})) {
      if (
        (room === 'all' || rooms.includes(room)) &&
        session !== 'placeholder' &&
        !!session?.title &&
        session.track === track
      ) {
        count++;
      }
    }
  }
  return count;
}
