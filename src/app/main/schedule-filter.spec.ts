import { countTalksInTrack, type Schedule } from './schedule-filter';

describe('countTalksInTrack', () => {
  it('counts the talks the grid shows, by their stored track', () => {
    const peopleTalk = { $key: 'talk-1', title: 'People talk', track: 'People' };
    const schedule: Schedule = {
      rooms: ['Auditorium', 'Schulze 127'],
      startTimes: ['08:00', '09:00', '10:00', '11:00'],
      gridData: {
        '08:00': { all: { title: 'Registration', track: 'all' } },
        '09:00': { Auditorium: peopleTalk, 'Schulze 127': 'placeholder' },
        '10:00': {
          Auditorium: { title: 'Agents talk', track: 'Agents' },
          'Schulze 127': { title: 'Other talk', track: 'People' },
        },
        '11:00': { undefined: { title: 'Unassigned', track: 'Agents' } },
      },
    };

    expect(countTalksInTrack(schedule, 'Agents')).toBe(1);
    expect(countTalksInTrack(schedule, 'People')).toBe(2);
    expect(countTalksInTrack(schedule, 'Business')).toBe(0);
    expect(countTalksInTrack(schedule, 'all')).toBe(1);

    peopleTalk.track = 'Agents';
    expect(countTalksInTrack(schedule, 'Agents')).toBe(2);
    expect(countTalksInTrack(schedule, 'People')).toBe(1);
  });
});
