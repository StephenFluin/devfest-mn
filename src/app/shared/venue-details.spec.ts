import { useEventDate } from './event-date';
import { mondayOf, showsVenueDetailsAt, venueDetailsDate } from './venue-details';

describe('mondayOf', () => {
  it('finds the start of the week, which ends on Sunday', () => {
    expect(mondayOf('2027-12-04')).toBe('2027-11-29');
    expect(mondayOf('2027-11-29')).toBe('2027-11-29');
    expect(mondayOf('2027-12-05')).toBe('2027-11-29');
  });
});

describe('when the home page shows venue details', () => {
  beforeEach(() => useEventDate('2027-12-04'));
  afterEach(() => useEventDate(undefined));

  const at = (time: string) => new Date(time).getTime();

  it('is from the Monday of the event week, Minneapolis time, and on through the event', () => {
    expect(showsVenueDetailsAt({}, at('2027-11-28T23:59:59-06:00'))).toBe(false);
    expect(showsVenueDetailsAt({}, at('2027-11-29T00:00:00-06:00'))).toBe(true);
    expect(showsVenueDetailsAt({}, at('2027-12-04T09:00:00-06:00'))).toBe(true);
  });

  it('follows the event date until an admin picks a day', () => {
    useEventDate('2027-10-02');
    expect(venueDetailsDate({})).toBe('2027-09-27');
    expect(venueDetailsDate({ venueDetailsFrom: '2027-09-01' })).toBe('2027-09-01');
  });

  it('starts on the day an admin picked, including in summer time', () => {
    const settings = { venueDetailsFrom: '2027-09-01' };
    expect(showsVenueDetailsAt(settings, at('2027-08-31T23:59:59-05:00'))).toBe(false);
    expect(showsVenueDetailsAt(settings, at('2027-09-01T00:00:00-05:00'))).toBe(true);
  });
});
