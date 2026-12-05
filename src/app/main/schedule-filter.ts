import type { Session } from '../shared/data.service';
import type { TalkTrack } from '../shared/tracks';
import type { UntypedJson } from '../shared/untyped-json';

export interface Schedule {
  startTimes: string[];
  /** Start time → room (or "all") → session, 'placeholder' for an open slot, or null when filtered. */
  gridData: UntypedJson;
  rooms: string[];
  /** Visible row spans after filtering. The sessions' original blocks still describe their duration. */
  rowSpans?: Record<string, Record<string, number>>;
}

/** Secondary topics for the 2026 program, keyed by session ID so title edits keep the assignment. */
const secondaryTracks: Readonly<Record<string, TalkTrack | undefined>> = {
  '-P5FIRs1mtk0o0WE-rLw': 'Agents', // Being Human in an AI World
  '-P5FIRs1BqxrkRfg3ibl': 'Engineering', // Everything is Fine and Nothing is Good
  '-P5FIRs1KFFW1mgFU_RZ': 'Agents', // AI as an Executive Function Bridge
  '-P655E07N62UrUUP_S6B': 'Engineering', // Let's build a shopping assistant JeolAI
  '-P5b8YimQSuERaOhv8zS': 'People', // Intentional Architecture in the Age of AI
  '-P6GZUvXGbQKQpGPjhl2': 'People', // Build the Business, not the Feature
  '-P5clbanMWwEHkZUvPS1': 'Business', // How AI Agents Play NiCE With Each Other
  '-P5FIRs1pTtwUgZCeR7k': 'Agents', // Patterns of 3rd Party API Integration
  '-P5ckOt3VV2RGUVm_FdN': 'Engineering', // Understanding A2A
  '-P5FIRs1tzErKkDPlIl7': 'People', // What's your rate?
  '-P6GZkOYArD2DZbRgfVJ': 'Engineering', // Rancho RoboGrande
  '-P7nysJsl_EqFOeW5aka': 'Business', // 7 mistakes in AI applications
  '-P5YVURFPqt28LNbprY4': 'Engineering', // Design and implementation for Age Verification Laws
  '-P7EiFnspgvMZkbWLI2a': 'Agents', // Connecting the Last Mile
  '-P66g8biGrgWeKkki1uh': 'Engineering', // The copyright problem with AI-generated code
};

export function filterScheduleByTrack(schedule: Schedule, track: TalkTrack) {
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
            (session.track === track || secondaryTracks[session.$key ?? ''] === track)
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
