import type { Session } from '../shared/data.service';
import type { UntypedJson } from '../shared/untyped-json';

export interface Schedule {
  startTimes: string[];
  /** Start time → room (or "all") → session, 'placeholder' for an open slot, or null when filtered. */
  gridData: UntypedJson;
  rooms: string[];
  /** Visible row spans after filtering. The sessions' original blocks still describe their duration. */
  rowSpans?: Record<string, Record<string, number>>;
}

export function filterScheduleByTrack(schedule: Schedule, track: string) {
  const { rooms, startTimes, gridData } = schedule;
  const rows = startTimes
    .map((time, index) => {
      const matches = Object.entries<Session | 'placeholder' | null>(gridData[time]).filter(
        (entry): entry is [string, Session] => {
          const [room, session] = entry;
          return (
            (room === 'all' || rooms.includes(room)) &&
            !!session &&
            session !== 'placeholder' &&
            !!session.title &&
            session.track === track
          );
        },
      );
      return { time, index, matches };
    })
    .filter(({ matches }) => matches.length);

  const filteredGrid: Schedule = { rooms, startTimes: [], gridData: {}, rowSpans: {} };
  const occupiedUntil = new Map<string, number>();
  let count = 0;

  for (const [visibleIndex, { time, index, matches }] of rows.entries()) {
    filteredGrid.startTimes.push(time);
    const slot = Object.fromEntries(matches);
    filteredGrid.gridData[time] = slot;
    const spans = (filteredGrid.rowSpans[time] = {});
    count += matches.length;

    if (slot['all']) continue;

    for (const room of rooms) {
      const session = slot[room];
      if (session) {
        const endIndex = index + (session.blocks || 1);
        occupiedUntil.set(room, endIndex);
        let visibleEnd = visibleIndex + 1;
        while (visibleEnd < rows.length && rows[visibleEnd].index < endIndex) visibleEnd++;
        spans[room] = visibleEnd - visibleIndex;
      } else if ((occupiedUntil.get(room) ?? 0) <= index) {
        slot[room] = null;
      }
    }
  }

  return { schedule: filteredGrid, count };
}
