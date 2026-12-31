import { environment } from '../../environments/environment';
import {
  eventDate,
  eventDateAnnounced,
  eventDateDisplay,
  siteDescription,
  useEventDate,
  usualEventDate,
} from './event-date';
import { conferenceEvent, eventUtcOffset, ticketSalesEnd } from './event-data';

describe('the event date', () => {
  // Spec files can share one copy of the date, so start clean as well as clean up.
  beforeEach(() => useEventDate(undefined));
  afterEach(() => useEventDate(undefined));

  it('is to be announced until an admin sets it, counting on the usual day', () => {
    expect(eventDateAnnounced()).toBe(false);
    expect(eventDate()).toBe(usualEventDate(environment.year));
    expect(eventDateDisplay()).toBe('a date to be announced');
    expect(conferenceEvent({ showRegister: false })).not.toHaveProperty('startDate');
  });

  it('follows the setting everywhere once it is set', () => {
    useEventDate('2027-10-02');
    expect(eventDateAnnounced()).toBe(true);
    expect(eventDateDisplay()).toBe('Saturday, October 2nd');
    expect(siteDescription()).toContain('on Saturday, October 2nd,');
    // Still summer time in October.
    expect(eventUtcOffset()).toBe('-05:00');
    expect(ticketSalesEnd().toISOString()).toBe('2027-10-03T04:59:59.000Z');
    expect(conferenceEvent({ showRegister: false })).toMatchObject({
      startDate: '2027-10-02T09:00:00-05:00',
    });
  });

  it('ignores anything that is not a date', () => {
    useEventDate('soon');
    expect(eventDateAnnounced()).toBe(false);
  });
});

describe('usualEventDate', () => {
  it('is the first Saturday in December', () => {
    expect(usualEventDate('2025')).toBe('2025-12-06');
    expect(usualEventDate('2026')).toBe('2026-12-05');
    expect(usualEventDate('2027')).toBe('2027-12-04');
    expect(usualEventDate('2029')).toBe('2029-12-01');
    expect(usualEventDate('2024')).toBe('2024-12-07');
  });
});
