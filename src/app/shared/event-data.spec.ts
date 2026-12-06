import { environment } from '../../environments/environment';
import { Session, Speaker } from './data.service';
import {
  centralUtcOffset,
  EVENT_ID,
  eventUtcOffset,
  formatMinnesotaTime,
  scheduledSessionEvents,
  sessionEnd,
  travelMinutes,
  DEFAULT_TRAVEL_MINUTES,
  MAX_TRAVEL_MINUTES,
  sessionEvent,
  ticketSalesEnd,
  ticketsOnSaleAt,
  withOffset,
} from './event-data';

describe('centralUtcOffset', () => {
  it("is Minneapolis's offset on that date, in winter and in summer time", () => {
    expect(centralUtcOffset('2026-12-05')).toBe('-06:00');
    expect(centralUtcOffset('2026-07-04')).toBe('-05:00');
  });
});

describe('ticketsOnSaleAt', () => {
  it('ends at 11:59:59pm Minneapolis time on the event date', () => {
    expect(ticketSalesEnd.toISOString()).toBe(
      new Date(`${environment.eventDate}T23:59:59${eventUtcOffset}`).toISOString(),
    );
  });

  it('sells tickets through the end of the event day and not after', () => {
    const end = ticketSalesEnd.getTime();
    expect(ticketsOnSaleAt(true, end - 86_400_000)).toBe(true);
    expect(ticketsOnSaleAt(true, end)).toBe(true);
    expect(ticketsOnSaleAt(true, end + 1000)).toBe(false);
  });

  it('never sells tickets while showRegister is off', () => {
    expect(ticketsOnSaleAt(false, ticketSalesEnd.getTime() - 86_400_000)).toBe(false);
  });
});

describe('withOffset', () => {
  it('leaves a time that already has a zone alone', () => {
    expect(withOffset('2026-12-05T13:40-06:00')).toBe('2026-12-05T13:40-06:00');
    expect(withOffset('2026-12-05T19:40:00Z')).toBe('2026-12-05T19:40:00Z');
  });

  it("gives an older, zoneless time the event's offset", () => {
    expect(withOffset('2026-12-05T13:40:00')).toBe(`2026-12-05T13:40:00${eventUtcOffset}`);
  });

  it('adds the seconds a date needs before its offset', () => {
    expect(withOffset('2026-12-05T13:40')).toBe(`2026-12-05T13:40:00${eventUtcOffset}`);
  });
});

describe('formatMinnesotaTime', () => {
  it('formats on-the-hour and off-the-hour times in Minneapolis time', () => {
    expect(formatMinnesotaTime('2026-12-05T09:00:00-06:00')).toBe('9 AM');
    expect(formatMinnesotaTime('2026-12-05T09:15:00-06:00')).toBe('9:15 AM');
    expect(formatMinnesotaTime('2026-12-05T12:00:00-06:00')).toBe('12 PM');
    expect(formatMinnesotaTime('2026-12-05T13:40:00-06:00')).toBe('1:40 PM');
    expect(formatMinnesotaTime('2026-12-05T19:00:00-06:00')).toBe('7 PM');
  });

  it('handles midnight properly instead of outputting 0 AM', () => {
    expect(formatMinnesotaTime('2026-12-05T00:00:00-06:00')).toBe('12 AM');
    expect(formatMinnesotaTime('2026-12-05T00:05:00-06:00')).toBe('12:05 AM');
  });

  it('handles UTC timestamps across winter (CST) and summer (CDT) DST', () => {
    // 15:00Z in December is 9 AM CST (-06:00)
    expect(formatMinnesotaTime('2026-12-05T15:00:00Z')).toBe('9 AM');
    // 14:00Z in July is 9 AM CDT (-05:00)
    expect(formatMinnesotaTime('2026-07-15T14:00:00Z')).toBe('9 AM');
    expect(formatMinnesotaTime(new Date('2026-07-15T18:30:00Z'))).toBe('1:30 PM');
  });

  it('interprets zoneless ISO strings in Minneapolis time', () => {
    expect(formatMinnesotaTime(`${environment.eventDate}T09:00`)).toBe('9 AM');
    expect(formatMinnesotaTime(`${environment.eventDate}T13:40:00`)).toBe('1:40 PM');
  });

  it('handles empty, nullish, and legacy non-ISO inputs safely', () => {
    expect(formatMinnesotaTime(undefined)).toBe('');
    expect(formatMinnesotaTime(null)).toBe('');
    expect(formatMinnesotaTime('')).toBe('');
    expect(formatMinnesotaTime('Morning AM')).toBe('AM');
    expect(formatMinnesotaTime('Afternoon')).toBe('PM');
  });
});

describe('sessionEnd', () => {
  const at = (time: string) => `2026-12-05T${time}-06:00`;
  const talk = (
    $key: string,
    time: string | undefined,
    room: string,
    more: Partial<Session> = {},
  ): Session => ({ $key, title: $key, room, startTime: time && at(time), ...more });
  const ends = (session: Session, schedule: Session[], travelMinutes = 5) =>
    sessionEnd(session, schedule, travelMinutes)?.toISOString();
  const iso = (time: string) => new Date(at(time)).toISOString();

  it('is an hour after the start when nothing follows', () => {
    const only = talk('only', '16:40', 'Auditorium');
    expect(ends(only, [only])).toBe(iso('17:40'));
  });

  it('is an hour per block', () => {
    const workshop = talk('workshop', '13:00', 'Schulze 127', { blocks: 2 });
    expect(ends(workshop, [workshop])).toBe(iso('15:00'));
  });

  it('is when the next session in the same room starts, if that is sooner', () => {
    const first = talk('first', '09:15', 'Auditorium');
    const next = talk('next', '09:55', 'Auditorium');
    const later = talk('later', '10:35', 'Auditorium');
    expect(ends(first, [later, next, first])).toBe(iso('09:55'));
  });

  it("isn't cut short by a session in another room", () => {
    const first = talk('first', '09:15', 'Auditorium');
    const elsewhere = talk('elsewhere', '09:55', 'Schulze 127');
    expect(ends(first, [first, elsewhere])).toBe(iso('10:15'));
  });

  it('is cut short by a session for everyone, whatever its room', () => {
    const last = talk('last', '16:40', 'Schulze 127');
    const closing = talk('closing', '17:20', 'Auditorium', { track: 'all' });
    expect(ends(last, [last, closing])).toBe(iso('17:20'));
  });

  it('ends a session for everyone when any room starts its next session', () => {
    const welcome = talk('welcome', '09:00', 'Auditorium', { track: 'all' });
    const first = talk('first', '09:15', 'Schulze 127');
    expect(ends(welcome, [welcome, first])).toBe(iso('09:15'));
  });

  it('ignores sessions that start at the same time or have no time yet', () => {
    const first = talk('first', '09:15', 'Auditorium');
    const clash = talk('clash', '09:15', 'Auditorium');
    const unscheduled = talk('unscheduled', undefined, 'Auditorium');
    expect(ends(first, [first, clash, unscheduled])).toBe(iso('10:15'));
  });

  describe('between back-to-back talks', () => {
    const by = { speakers: { a: 'jane' } };

    it('ends 5 minutes before the next talk in its room', () => {
      const first = talk('first', '09:15', 'Auditorium', by);
      const next = talk('next', '09:55', 'Auditorium', by);
      expect(ends(first, [first, next])).toBe(iso('09:50'));
    });

    it('ends 5 minutes before a talk in another room starts as it ends', () => {
      const first = talk('first', '09:15', 'Auditorium', by);
      const elsewhere = talk('elsewhere', '10:15', 'Schulze 127', by);
      expect(ends(first, [first, elsewhere])).toBe(iso('10:10'));
    });

    it('ends 5 minutes before a talk for everyone', () => {
      const last = talk('last', '16:40', 'Schulze 127', by);
      const closing = talk('closing', '17:20', 'Auditorium', { track: 'all', ...by });
      expect(ends(last, [last, closing])).toBe(iso('17:15'));
    });

    it('runs right up to a break, like lunch', () => {
      const first = talk('first', '11:15', 'Auditorium', by);
      const lunch = talk('lunch', '11:50', 'Lunch Room', { track: 'all' });
      expect(ends(first, [first, lunch])).toBe(iso('11:50'));
    });

    it("doesn't shorten a break", () => {
      const lunch = talk('lunch', '11:50', 'Lunch Room', { track: 'all' });
      const next = talk('next', '13:00', 'Auditorium', by);
      expect(ends(lunch, [lunch, next])).toBe(iso('12:50'));
      const registration = talk('registration', '08:00', 'Auditorium', { track: 'all' });
      const welcome = talk('welcome', '09:00', 'Auditorium', { track: 'all', ...by });
      expect(ends(registration, [registration, welcome])).toBe(iso('09:00'));
    });

    it('ends as many minutes early as the setting says, or not at all at 0', () => {
      const first = talk('first', '09:15', 'Auditorium', by);
      const next = talk('next', '09:55', 'Auditorium', by);
      expect(ends(first, [first, next], 10)).toBe(iso('09:45'));
      expect(ends(first, [first, next], 0)).toBe(iso('09:55'));
    });

    it("doesn't shorten a talk with nothing right after it", () => {
      const first = talk('first', '09:15', 'Auditorium', by);
      const later = talk('later', '10:35', 'Auditorium', by);
      expect(ends(first, [first, later])).toBe(iso('10:15'));
    });
  });

  it('is null without a start time, or with one that is not a date', () => {
    expect(sessionEnd(talk('unscheduled', undefined, 'Auditorium'), [], 5)).toBeNull();
    expect(sessionEnd({ $key: 'bad', startTime: 'tomorrow-ish' }, [], 5)).toBeNull();
  });
});

describe('travelMinutes', () => {
  it('is the saved setting', () => {
    expect(travelMinutes({ travelMinutes: 10 })).toBe(10);
    expect(travelMinutes({ travelMinutes: 0 })).toBe(0);
  });

  it('is the default while unset or not a whole number of minutes in range', () => {
    expect(travelMinutes({})).toBe(DEFAULT_TRAVEL_MINUTES);
    expect(travelMinutes({ travelMinutes: -1 })).toBe(DEFAULT_TRAVEL_MINUTES);
    expect(travelMinutes({ travelMinutes: 2.5 })).toBe(DEFAULT_TRAVEL_MINUTES);
    expect(travelMinutes({ travelMinutes: MAX_TRAVEL_MINUTES + 1 })).toBe(DEFAULT_TRAVEL_MINUTES);
  });
});

describe('sessionEvent', () => {
  const at = (time: string) => `${environment.eventDate}T${time}${eventUtcOffset}`;
  const speakers: Record<string, Speaker> = {
    jane: { $key: 'jane', name: 'Jane Doe', published: true },
    hidden: { $key: 'hidden', name: 'Not Yet', published: false },
  };
  const lookup = (key: string) => speakers[key];
  const talk: Session = {
    $key: 'abc123',
    title: 'Agents and You',
    startTime: at('13:40'),
    room: 'Schulze 127',
    speakers: { a: 'jane', b: 'hidden', c: 'gone' },
  };
  const next: Session = {
    $key: 'next',
    title: 'Next',
    startTime: at('14:20'),
    room: 'Schulze 127',
  };

  it('is null until the schedule is announced', () => {
    expect(
      sessionEvent(talk, [talk, next], lookup, {
        showSchedule: false,
        showRegister: true,
        travelMinutes: 5,
      }),
    ).toBeNull();
  });

  it('is null for a session with no title or no time yet', () => {
    const announced = { showSchedule: true, showRegister: true, travelMinutes: 5 };
    expect(sessionEvent({ ...talk, startTime: undefined }, [talk], lookup, announced)).toBeNull();
    expect(sessionEvent({ ...talk, title: undefined }, [talk], lookup, announced)).toBeNull();
  });

  it('describes the session with its times in Minneapolis time and its room at the venue', () => {
    const event = sessionEvent(talk, [talk, next], lookup, {
      showSchedule: true,
      showRegister: true,
      travelMinutes: 5,
    });
    expect(event).toMatchObject({
      '@type': 'Event',
      '@id': `${environment.siteUrl}/schedule/abc123/agents-and-you#event`,
      name: 'Agents and You',
      startDate: at('13:40'),
      endDate: `${environment.eventDate}T14:20:00${eventUtcOffset}`,
      location: { '@type': 'Place', name: 'Schulze 127' },
    });
  });

  it('names only published speakers as performers', () => {
    const event = sessionEvent(talk, [talk], lookup, {
      showSchedule: true,
      showRegister: true,
      travelMinutes: 5,
    });
    expect(event.performer).toEqual([
      {
        '@type': 'Person',
        name: 'Jane Doe',
        url: `${environment.siteUrl}/speakers/jane/jane-doe`,
      },
    ]);
  });

  it('offers tickets only while the site sells them', () => {
    // Ticket sales also end after the event day, so check on a day they're still open.
    vi.useFakeTimers();
    vi.setSystemTime(ticketSalesEnd.getTime() - 86_400_000);
    try {
      const open = { showSchedule: true, showRegister: true, travelMinutes: 5, standalone: true };
      const selling = sessionEvent(talk, [talk], lookup, open);
      const notSelling = sessionEvent(talk, [talk], lookup, { ...open, showRegister: false });
      expect(selling).toHaveProperty('offers');
      expect(selling.superEvent).toHaveProperty('offers');
      expect(notSelling).not.toHaveProperty('offers');
      expect(notSelling.superEvent).not.toHaveProperty('offers');
    } finally {
      vi.useRealTimers();
    }
  });

  it('points back to the conference only on its own page', () => {
    const nested = sessionEvent(talk, [talk], lookup, {
      showSchedule: true,
      showRegister: true,
      travelMinutes: 5,
    });
    const own = sessionEvent(talk, [talk], lookup, {
      showSchedule: true,
      showRegister: true,
      travelMinutes: 5,
      standalone: true,
    });
    expect(nested).not.toHaveProperty('superEvent');
    expect(own.superEvent).toMatchObject({ '@id': EVENT_ID });
  });
});

describe('scheduledSessionEvents', () => {
  const at = (time: string) => `${environment.eventDate}T${time}${eventUtcOffset}`;
  const first: Session = { $key: 'a', title: 'First', startTime: at('09:15'), room: 'Auditorium' };
  const second: Session = {
    $key: 'b',
    title: 'Second',
    startTime: at('09:55'),
    room: 'Auditorium',
  };
  const unscheduled: Session = { $key: 'c', title: 'Someday', room: 'Auditorium' };
  const names = (sessions: Session[], showSchedule = true) =>
    scheduledSessionEvents(sessions, () => undefined, {
      showSchedule,
      showRegister: true,
      travelMinutes: 5,
    }).map((event) => event.name);

  it('lists sessions in schedule order', () => {
    expect(names([second, first])).toEqual(['First', 'Second']);
  });

  it('leaves out a session with no time yet', () => {
    expect(names([first, unscheduled])).toEqual(['First']);
  });

  it('keeps schedule order when a session with no time is listed between two with one', () => {
    expect(names([second, unscheduled, first])).toEqual(['First', 'Second']);
  });

  it('orders an older session saved without a time zone by its Minneapolis time', () => {
    // 16:00 with no zone is later than 15:00 Central, wherever this runs (the server is on UTC).
    const zoned: Session = { $key: 'z', title: 'Zoned', startTime: at('15:00') };
    const zoneless: Session = {
      $key: 'o',
      title: 'Zoneless',
      startTime: `${environment.eventDate}T16:00`,
    };
    expect(names([zoneless, zoned])).toEqual(['Zoned', 'Zoneless']);
  });

  it('is empty until the schedule is announced', () => {
    expect(names([first, second], false)).toEqual([]);
  });
});
