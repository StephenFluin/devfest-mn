/**
 * This year's tracks, which color sessions on the schedule (styles.scss has a color for each,
 * by name). The session editor suggests these, and the schedule's legend explains them.
 */
export const TALK_TRACKS = [
  { name: 'Agents', label: 'Agents' },
  { name: 'Engineering', label: 'Engineering' },
  { name: 'People', label: 'People' },
  { name: 'Business', label: 'Business' },
] as const;

export type TalkTrack = (typeof TALK_TRACKS)[number]['name'];

export const TRACKS: { name: string; label: string }[] = [
  ...TALK_TRACKS,
  { name: 'Keynote', label: 'Keynote' },
  { name: 'all', label: 'For everyone' },
];
