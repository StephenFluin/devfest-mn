import { eventDate } from './event-date';
import { environment } from '../../environments/environment';
import {
  byStart,
  fillCounts,
  isVolunteerKey,
  shiftCalendarEvent,
  shiftsOf,
  shiftStarted,
  signUpProblem,
  volunteerDetails,
  volunteerSignUpsClose,
  volunteerSignUpsOpenAt,
  clashes,
  dayLabel,
  emailList,
  roster,
  Shift,
  shiftEmails,
  shiftsByDay,
  shiftsOverlap,
  shiftTime,
  shiftTimes,
  shortDayLabel,
  SignUps,
  splitShiftTime,
  volunteerKey,
  VolunteerProfile,
  volunteersOn,
} from './volunteering';

const shift = (key: string, start: string, end: string, role = 'checkin'): Shift => ({
  $key: key,
  role,
  start: shiftTime('2027-12-04', start),
  end: shiftTime('2027-12-04', end),
  needed: 2,
});

const early = shift('early', '07:00', '09:00');
const overlapping = shift('overlapping', '08:00', '10:00', 'registration');
const after = shift('after', '09:00', '11:00');
const setup: Shift = {
  $key: 'setup',
  role: 'setup',
  start: shiftTime('2027-12-03', '17:00'),
  end: shiftTime('2027-12-03', '20:00'),
  needed: 6,
};

const pat: VolunteerProfile = { $key: 'pat@example,com', email: 'pat@example.com', name: 'Pat' };
const sam: VolunteerProfile = {
  $key: 'sam@example,com',
  email: 'Sam@Example.com',
  name: 'Sam',
  phone: '612-555-0100',
};

describe('volunteer shifts', () => {
  it('are saved in Minneapolis time, whatever the season', () => {
    expect(shiftTime('2027-12-04', '07:00')).toBe('2027-12-04T07:00:00-06:00');
    expect(shiftTime('2027-07-04', '07:00')).toBe('2027-07-04T07:00:00-05:00');
    expect(splitShiftTime('2027-12-04T07:30:00-06:00')).toEqual({
      date: '2027-12-04',
      time: '07:30',
    });
  });

  it('read as times of day, and their day as a date', () => {
    expect(shiftTimes(early)).toBe('7 AM – 9 AM');
    expect(shiftTimes(shift('x', '12:30', '13:45'))).toBe('12:30 PM – 1:45 PM');
    expect(dayLabel(setup.start)).toBe('Friday, December 3');
    expect(shortDayLabel(setup.start)).toBe('Fri, Dec 3');
  });

  it('overlap when they share time, but not when one ends as the next starts', () => {
    expect(shiftsOverlap(early, overlapping)).toBe(true);
    expect(shiftsOverlap(overlapping, early)).toBe(true);
    expect(shiftsOverlap(early, after)).toBe(false);
    expect(shiftsOverlap(early, setup)).toBe(false);
  });

  it('group by the day they start on, in time order', () => {
    expect(shiftsByDay([after, early, setup, overlapping])).toEqual([
      { day: 'Friday, December 3', shifts: [setup] },
      { day: 'Saturday, December 4', shifts: [early, overlapping, after] },
    ]);
    expect([after, early].sort(byStart)).toEqual([early, after]);
  });
});

describe('sign-ups', () => {
  const signUps: SignUps = {
    early: { [sam.$key]: { signedUpAt: 20 }, [pat.$key]: { signedUpAt: 10 } },
    overlapping: { [pat.$key]: { signedUpAt: 30, addedBy: 'admin@example.com' } },
    setup: { [sam.$key]: { signedUpAt: 5 } },
  };
  const shifts = [early, overlapping, after, setup];

  it('list a shift’s volunteers in the order they signed up', () => {
    expect(volunteersOn('early', signUps)).toEqual([pat.$key, sam.$key]);
    expect(volunteersOn('after', signUps)).toEqual([]);
  });

  it('find the shifts a volunteer is already on at the same time', () => {
    expect(clashes(pat.$key, early, shifts, signUps)).toEqual([overlapping]);
    expect(clashes(sam.$key, overlapping, shifts, signUps)).toEqual([early]);
    expect(clashes(sam.$key, after, shifts, signUps)).toEqual([]);
  });

  it('make a roster of everyone on a shift, with their shifts in time order', () => {
    const nobody: VolunteerProfile = {
      $key: 'gone@example,com',
      email: 'gone@example.com',
      name: 'Gone',
    };
    expect(roster([sam, pat, nobody], shifts, signUps)).toEqual([
      { ...pick(pat), shifts: [early, overlapping], signedUpAt: 10 },
      { ...pick(sam), shifts: [setup, early], signedUpAt: 5 },
    ]);
  });

  it('still show someone whose profile is missing', () => {
    const [entry] = roster([], [early], { early: { 'lee@example,com': {} } });
    expect(entry).toMatchObject({ name: 'lee@example.com', email: 'lee@example.com' });
  });

  it('give each shift’s emails once, ready to paste', () => {
    expect(shiftEmails(['early', 'overlapping'], signUps, [pat, sam])).toBe(
      'pat@example.com, Sam@Example.com',
    );
  });
});

describe('email lists', () => {
  it('separate addresses with commas and leave out repeats and blanks', () => {
    expect(emailList(['a@x.com', ' b@x.com ', 'A@X.com', undefined, ''])).toBe('a@x.com, b@x.com');
    expect(emailList([])).toBe('');
  });

  it('key volunteers by email, the same way however it’s typed', () => {
    expect(volunteerKey(' Pat.Lee@Example.com ')).toBe('pat,lee@example,com');
  });

  it('refuses keys that could point a database request at another path', () => {
    expect(isVolunteerKey(volunteerKey("pat.o'lee+mn@example.com"))).toBe(true);
    for (const email of [
      '%2e%2e/settings%2ejson#',
      '%2e%2e',
      'a/b@example.com',
      'a?b@example.com',
      'a#b@example.com',
      'a\\b@example.com',
      '',
    ]) {
      expect(isVolunteerKey(volunteerKey(email))).toBe(false);
    }
  });
});

describe('signing up for a shift', () => {
  const before = new Date(early.start).getTime() - 60_000;
  const roleName = (key: string) => ({ checkin: 'Check-in', registration: 'Registration' })[key];
  const problem = (overrides: Partial<Parameters<typeof signUpProblem>[0]>) =>
    signUpProblem({
      shift: early,
      shifts: [early, overlapping, after, setup],
      mine: [],
      filled: 0,
      now: before,
      roleName,
      ...overrides,
    });

  it('is open while the switch is on, until the event day ends', () => {
    const close = volunteerSignUpsClose().getTime();
    expect(volunteerSignUpsClose().toISOString()).toBe(
      new Date(`${eventDate()}T23:59:59-06:00`).toISOString(),
    );
    expect(volunteerSignUpsOpenAt(true, close)).toBe(true);
    expect(volunteerSignUpsOpenAt(true, close + 1000)).toBe(false);
    expect(volunteerSignUpsOpenAt(false, close - 1000)).toBe(false);
    expect(volunteerSignUpsOpenAt(undefined, close - 1000)).toBe(false);
  });

  it('works for an open place on a shift that has not started', () => {
    expect(problem({})).toBeUndefined();
    expect(problem({ filled: 1 })).toBeUndefined();
    // Back to back isn't a clash.
    expect(problem({ mine: ['after'] })).toBeUndefined();
  });

  it('is refused once the shift starts', () => {
    expect(shiftStarted(early, new Date(early.start).getTime())).toBe(true);
    expect(problem({ now: new Date(early.start).getTime() })).toBe(
      'This shift has already started.',
    );
  });

  it('is refused when the shift is full, even if an admin overfilled it', () => {
    expect(problem({ filled: 2 })).toBe('This shift is full.');
    expect(problem({ filled: 3 })).toBe('This shift is full.');
  });

  it('is refused for a shift you are on, or one that overlaps yours', () => {
    expect(problem({ mine: ['early'] })).toBe("You're already on this shift.");
    expect(problem({ mine: ['overlapping'] })).toBe(
      'It overlaps your Registration shift, Sat, Dec 4, 8 AM – 10 AM.',
    );
  });
});

describe('volunteer details', () => {
  it('are trimmed, with an empty phone or note left out', () => {
    expect(volunteerDetails({ name: ' Pat ', phone: ' ', note: 'Can lift boxes' })).toEqual({
      details: { name: 'Pat', note: 'Can lift boxes' },
    });
    expect(volunteerDetails({ name: 'Pat', phone: '612-555-0100' })).toEqual({
      details: { name: 'Pat', phone: '612-555-0100' },
    });
  });

  it('need a name, and text no longer than the limits', () => {
    expect(volunteerDetails({ name: ' ' })).toEqual({ error: 'Enter your name.' });
    expect(volunteerDetails(null)).toEqual({ error: 'Enter your name.' });
    expect(volunteerDetails({ name: 'Pat', phone: 6125550100 })).toEqual({
      error: 'Name, phone and note must be text.',
    });
    expect(volunteerDetails({ name: 'Pat', note: 'x'.repeat(501) })).toEqual({
      error: 'Your note can be at most 500 characters.',
    });
  });
});

describe("volunteers' shifts", () => {
  const signUps: SignUps = {
    early: { [sam.$key]: {}, [pat.$key]: {} },
    overlapping: { [pat.$key]: {} },
    setup: { [sam.$key]: {} },
  };

  it('are counted without saying who is on them', () => {
    expect(fillCounts(signUps)).toEqual({ setup: 1, early: 2, overlapping: 1 });
    expect(fillCounts(null)).toEqual({});
  });

  it('are found by volunteer', () => {
    expect(shiftsOf(sam.$key, signUps)).toEqual(['early', 'setup']);
    expect(shiftsOf('nobody', signUps)).toEqual([]);
  });

  it('go in a calendar with the role and the venue', () => {
    const event = shiftCalendarEvent(early, { name: 'Check-in', description: 'Hand out badges.' });
    expect(event).toMatchObject({
      uid: 'volunteer-early@devfest.mn',
      title: `Check-in shift · DevFestMN ${environment.year}`,
      start: new Date('2027-12-04T13:00:00Z'),
      end: new Date('2027-12-04T15:00:00Z'),
      location: `${environment.venueName}, ${environment.venueAddress}`,
    });
    expect(event.description).toContain('Hand out badges.');
  });
});

function pick({ $key, name, email, phone, note }: VolunteerProfile) {
  return { key: $key, name, email, phone, note };
}
