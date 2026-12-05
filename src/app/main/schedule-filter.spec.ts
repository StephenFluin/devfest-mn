import { filterScheduleByTrack, type Schedule } from './schedule-filter';

const rooms = ['Auditorium', 'Schulze 127'];

describe('filterScheduleByTrack', () => {
  it('matches primary and secondary tracks by session ID without changing the primary track', () => {
    const crossListed = {
      $key: '-P5FIRs1mtk0o0WE-rLw',
      title: 'Updated talk title',
      track: 'People',
    };
    const primary = { title: 'Agents talk', track: 'Agents' };
    const schedule: Schedule = {
      rooms,
      startTimes: ['08:00', '09:00', '10:00', '11:00'],
      gridData: {
        '08:00': { all: { title: 'Registration', track: 'all' } },
        '09:00': { Auditorium: crossListed, 'Schulze 127': 'placeholder' },
        '10:00': { Auditorium: primary, 'Schulze 127': { title: 'Other talk', track: 'People' } },
        '11:00': { undefined: { title: 'Unassigned', track: 'Agents' } },
      },
    };

    const result = filterScheduleByTrack(schedule, 'Agents');
    expect(result.count).toBe(2);
    expect(result.schedule.startTimes).toEqual(['09:00', '10:00']);
    expect(result.schedule.gridData).toEqual({
      '09:00': { Auditorium: crossListed, 'Schulze 127': null },
      '10:00': { Auditorium: primary, 'Schulze 127': null },
    });
    expect(crossListed.track).toBe('People');
    expect(schedule.gridData['09:00']['Schulze 127']).toBe('placeholder');
    expect(filterScheduleByTrack(schedule, 'People').count).toBe(2);
    expect(filterScheduleByTrack(schedule, 'Business').count).toBe(0);
  });

  it('spans only the visible rows covered by a workshop and keeps its duration', () => {
    const workshop = { title: 'Hands-on Workshop', track: 'Engineering', blocks: 2 };
    const schedule: Schedule = {
      rooms,
      startTimes: ['13:00', '13:40', '14:40'],
      gridData: {
        '13:00': { 'Schulze 127': workshop },
        '13:40': { Auditorium: { title: 'Patterns', track: 'Engineering' } },
        '14:40': { Auditorium: { title: 'A2A', track: 'Engineering' } },
      },
    };

    const overlapping = filterScheduleByTrack(schedule, 'Engineering').schedule;
    expect(overlapping.rowSpans['13:00']['Schulze 127']).toBe(2);
    expect(overlapping.gridData['13:40']).not.toHaveProperty('Schulze 127');
    expect(overlapping.gridData['14:40']['Schulze 127']).toBeNull();

    schedule.gridData['13:40']['Auditorium'].track = 'Agents';
    const compact = filterScheduleByTrack(schedule, 'Engineering').schedule;
    expect(compact.startTimes).toEqual(['13:00', '14:40']);
    expect(compact.rowSpans['13:00']['Schulze 127']).toBe(1);
    expect(compact.gridData['13:00']['Schulze 127'].blocks).toBe(2);
    expect(compact.gridData['14:40']['Schulze 127']).toBeNull();
  });
});
