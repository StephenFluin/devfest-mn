import { computed } from '@angular/core';
import { environment } from '../../environments/environment';
import type { CalendarEvent } from './calendar';
import { centralUtcOffset, eventUtcOffset, formatMinnesotaTime } from './event-data';
import { eventDate } from './event-date';

/**
 * Volunteering: Roles the event needs help with, Shifts of each Role, and the Sign-ups that put
 * Volunteers on them (see GLOSSARY.md). Admins manage it all at /admin/volunteers.
 */

/** volunteerRoles/<key>: a kind of help the event needs, such as Check-in. */
export interface VolunteerRole {
  $key?: string;
  name: string;
  description?: string;
  /** Position in the list of Roles. */
  order?: number;
}

/** volunteerShifts/<key>: one Role during one time window. */
export interface Shift {
  $key?: string;
  /** The Role's key. */
  role: string;
  /** Minneapolis time with its offset, e.g. "2027-12-04T07:00:00-06:00". */
  start: string;
  end: string;
  /** How many Volunteers the Shift needs. */
  needed: number;
}

/** volunteerSignups/<shift key>/<volunteer key>: one Volunteer on one Shift. */
export interface SignUp {
  signedUpAt?: number;
  /** The Admin's email, for Volunteers an Admin added by hand. */
  addedBy?: string;
}

/** Every Shift's Sign-ups, by Shift key, then by volunteer key. */
export type SignUps = Record<string, Record<string, SignUp>>;

/**
 * volunteerProfiles/<volunteer key>: how to reach someone who has signed up. Keyed by their email
 * (see volunteerKey), so Sign-ups an Admin adds by hand become theirs when they sign in with it.
 */
export interface VolunteerProfile {
  $key?: string;
  email: string;
  name: string;
  phone?: string;
  note?: string;
}

/** A profile's key: the email, lowercase, with dots (not allowed in keys) as commas. */
export function volunteerKey(email: string) {
  return email.trim().toLowerCase().replace(/\./g, ',');
}

/**
 * Whether a volunteer key is safe to put in a database address. Characters that mean something in
 * a URL (or that the database refuses in keys) could point a request at another path, such as
 * "%2e%2e/settings%2ejson#".
 */
export function isVolunteerKey(key: string) {
  return /^[^\s/\\?#%$[\]]{1,254}$/.test(key);
}

/** The most Volunteers one Shift can need, which the database rules also check. */
export const MAX_NEEDED = 200;

/** A Shift's start or end for a date ("2027-12-04") and time ("07:00"), in Minneapolis time. */
export function shiftTime(date: string, time: string) {
  return `${date}T${time}:00${centralUtcOffset(date)}`;
}

/** The date ("2027-12-04") and time ("07:00") of a Shift's start or end, for editing. */
export function splitShiftTime(value: string) {
  return { date: value.slice(0, 10), time: value.slice(11, 16) };
}

const ms = (value: string) => new Date(value).getTime();

/** Whether two Shifts share any time. One ending as the other starts doesn't count. */
export function shiftsOverlap(a: Pick<Shift, 'start' | 'end'>, b: Pick<Shift, 'start' | 'end'>) {
  return ms(a.start) < ms(b.end) && ms(b.start) < ms(a.end);
}

/** In order of when they start, then end. */
export function byStart(a: Shift, b: Shift) {
  return ms(a.start) - ms(b.start) || ms(a.end) - ms(b.end);
}

/** e.g. "7 AM – 9:30 AM". */
export function shiftTimes(shift: Pick<Shift, 'start' | 'end'>) {
  return `${formatMinnesotaTime(shift.start)} – ${formatMinnesotaTime(shift.end)}`;
}

const dayFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago',
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});

/** e.g. "Saturday, December 4", in Minneapolis. */
export function dayLabel(value: string) {
  return dayFormat.format(new Date(value));
}

const shortDayFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

/** e.g. "Sat, Dec 4", in Minneapolis. */
export function shortDayLabel(value: string | number) {
  return shortDayFormat.format(new Date(value));
}

/** Shifts in time order, grouped by the day they start on, in Minneapolis. */
export function shiftsByDay(shifts: Shift[]): { day: string; shifts: Shift[] }[] {
  const days: { day: string; shifts: Shift[] }[] = [];
  for (const shift of [...shifts].sort(byStart)) {
    const day = dayLabel(shift.start);
    const last = days.at(-1);
    if (last?.day === day) {
      last.shifts.push(shift);
    } else {
      days.push({ day, shifts: [shift] });
    }
  }
  return days;
}

/** The volunteer keys on a Shift, in the order they signed up. */
export function volunteersOn(shiftKey: string, signUps: SignUps): string[] {
  return Object.entries(signUps[shiftKey] ?? {})
    .sort(([, a], [, b]) => (a.signedUpAt ?? 0) - (b.signedUpAt ?? 0))
    .map(([key]) => key);
}

/** The other Shifts this Volunteer is on that share time with `shift`. */
export function clashes(volunteer: string, shift: Shift, shifts: Shift[], signUps: SignUps) {
  return shifts.filter(
    (other) =>
      other.$key !== shift.$key && signUps[other.$key]?.[volunteer] && shiftsOverlap(shift, other),
  );
}

/**
 * Emails ready to paste into a message's To or Bcc: separated by commas, each address once
 * whatever its capitalization, in the order given.
 */
export function emailList(emails: (string | undefined)[]) {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const email of emails) {
    const trimmed = email?.trim();
    if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
    seen.add(trimmed.toLowerCase());
    list.push(trimmed);
  }
  return list.join(', ');
}

/** A Volunteer on the roster: how to reach them and the Shifts they're on. */
export interface RosterEntry {
  key: string;
  name: string;
  email: string;
  phone?: string;
  note?: string;
  /** Their Shifts, in time order. */
  shifts: Shift[];
  /** When they took their first Shift. */
  signedUpAt?: number;
}

/**
 * Everyone on at least one Shift, by name. People whose every Sign-up was removed have a profile
 * but aren't Volunteers any more, so they're left out.
 */
export function roster(
  profiles: VolunteerProfile[],
  shifts: Shift[],
  signUps: SignUps,
): RosterEntry[] {
  const byKey = new Map(profiles.map((profile) => [profile.$key, profile]));
  const entries = new Map<string, RosterEntry>();
  for (const shift of [...shifts].sort(byStart)) {
    for (const [key, signUp] of Object.entries(signUps[shift.$key] ?? {})) {
      let entry = entries.get(key);
      if (!entry) {
        const profile = byKey.get(key);
        entry = {
          key,
          // A Sign-up without a profile shouldn't happen, but still shows who it was.
          name: profile?.name || key.replace(/,/g, '.'),
          email: profile?.email ?? key.replace(/,/g, '.'),
          phone: profile?.phone,
          note: profile?.note,
          shifts: [],
        };
        entries.set(key, entry);
      }
      entry.shifts.push(shift);
      if (signUp.signedUpAt && !(entry.signedUpAt <= signUp.signedUpAt)) {
        entry.signedUpAt = signUp.signedUpAt;
      }
    }
  }
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Volunteers on a set of Shifts, as an email list (see emailList). */
export function shiftEmails(shiftKeys: string[], signUps: SignUps, profiles: VolunteerProfile[]) {
  const byKey = new Map(profiles.map((profile) => [profile.$key, profile.email]));
  return emailList(
    shiftKeys.flatMap((shift) =>
      volunteersOn(shift, signUps).map((key) => byKey.get(key) ?? key.replace(/,/g, '.')),
    ),
  );
}

/**
 * When Volunteers can no longer sign up for anything: the end of the event day, in Minneapolis,
 * whatever the Site settings switch says.
 */
export const volunteerSignUpsClose = computed(
  () => new Date(`${eventDate()}T23:59:59${eventUtcOffset()}`),
);

/** Whether Volunteers can sign up at `now`: while the Site settings switch is on, until the event day ends. */
export function volunteerSignUpsOpenAt(switchedOn: boolean | undefined, now: number) {
  return switchedOn === true && now <= volunteerSignUpsClose().getTime();
}

/** Whether a Shift has started at `now`, so nobody can sign up for it or cancel. */
export function shiftStarted(shift: Pick<Shift, 'start'>, now: number) {
  return ms(shift.start) <= now;
}

/**
 * Why a Volunteer can't sign up for `shift` themselves, or undefined if they can. `mine` are the
 * keys of the Shifts they're already on, and `filled` how many people the Shift has. Admins aren't
 * held to this: they can overfill a Shift or double-book someone, with a warning.
 */
export function signUpProblem({
  shift,
  shifts,
  mine,
  filled,
  now,
  roleName,
}: {
  shift: Shift;
  shifts: Shift[];
  mine: string[];
  filled: number;
  now: number;
  roleName: (key: string) => string;
}): string | undefined {
  if (mine.includes(shift.$key)) return "You're already on this shift.";
  if (shiftStarted(shift, now)) return 'This shift has already started.';
  if (filled >= shift.needed) return 'This shift is full.';
  const clash = shifts.find(
    (other) =>
      other.$key !== shift.$key && mine.includes(other.$key) && shiftsOverlap(shift, other),
  );
  if (clash) {
    return `It overlaps your ${roleName(clash.role)} shift, ${shortDayLabel(clash.start)}, ${shiftTimes(clash)}.`;
  }
  return undefined;
}

/** The details a Volunteer gives about themselves; their email comes from their Google sign-in. */
export type VolunteerDetails = Pick<VolunteerProfile, 'name' | 'phone' | 'note'>;

/** The longest name, phone and note, which the database rules also check. */
export const DETAILS_LIMITS = { name: 100, phone: 40, note: 500 };

/**
 * A Volunteer's details from a request, trimmed, with an empty phone or note left out, or why
 * they can't be saved.
 */
export function volunteerDetails(body: unknown): { details: VolunteerDetails } | { error: string } {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const text = (key: keyof typeof DETAILS_LIMITS) => {
    const value = input[key];
    return typeof value === 'string' ? value.trim() : value == null ? '' : undefined;
  };
  const name = text('name');
  const phone = text('phone');
  const note = text('note');
  if (name === undefined || phone === undefined || note === undefined) {
    return { error: 'Name, phone and note must be text.' };
  }
  if (!name) return { error: 'Enter your name.' };
  for (const [key, value] of Object.entries({ name, phone, note })) {
    const limit = DETAILS_LIMITS[key as keyof typeof DETAILS_LIMITS];
    if (value.length > limit) {
      return { error: `Your ${key} can be at most ${limit} characters.` };
    }
  }
  return { details: { name, ...(phone && { phone }), ...(note && { note }) } };
}

/** A Shift as a calendar entry, for the Volunteer's own calendar. */
export function shiftCalendarEvent(shift: Shift, role: VolunteerRole | undefined): CalendarEvent {
  const url = `${environment.siteUrl}/volunteer`;
  return {
    uid: `volunteer-${shift.$key}@devfest.mn`,
    title: `${role?.name ?? 'Volunteer'} shift · DevFestMN ${environment.year}`,
    start: new Date(shift.start),
    end: new Date(shift.end),
    location: `${environment.venueName}, ${environment.venueAddress}`,
    description: [role?.description, `Thanks for volunteering! Your shifts: ${url}`]
      .filter(Boolean)
      .join('\n\n'),
    url,
  };
}

/** Where a Shift's calendar file is served (see server.ts), for Apple Calendar and Outlook. */
export const shiftIcsPath = (shiftKey: string) => `/calendar/volunteer-${shiftKey}.ics`;

/** What /api/volunteer answers: how full each Shift is, and the signed-in Volunteer's own. */
export interface VolunteerState {
  /** People on each Shift, by Shift key. Never who they are. */
  filled: Record<string, number>;
  /** The signed-in person, when there is one. */
  me?: {
    email: string;
    /** Their details, once they've given them (or an Admin added them). */
    profile?: VolunteerDetails;
    /** The keys of the Shifts they're on. */
    shifts: string[];
  };
}

/** How many people are on each Shift. */
export function fillCounts(signUps: SignUps | null): Record<string, number> {
  return Object.fromEntries(
    Object.entries(signUps ?? {}).map(([key, people]) => [key, Object.keys(people ?? {}).length]),
  );
}

/** The keys of the Shifts a Volunteer is on. */
export function shiftsOf(volunteer: string, signUps: SignUps | null): string[] {
  return Object.entries(signUps ?? {})
    .filter(([, people]) => people?.[volunteer])
    .map(([key]) => key);
}
