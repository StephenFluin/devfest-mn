import { computed } from '@angular/core';
import { environment } from '../../environments/environment';
import type { Session, Settings, Speaker } from './data.service';
import { eventDate, eventDateAnnounced, siteDescription } from './event-date';
import { slugify, summarize } from './slug';

/**
 * schema.org structured data for the conference and its sessions. Every page describes the conference
 * the same way and with the same @id, so search engines treat the home page, schedule, sessions,
 * and speakers as one event: the home page lists its speakers, the schedule its sessions (subEvent),
 * and each session and speaker page points back to it.
 */
export const EVENT_ID = `${environment.siteUrl}/#event`;

/** Minneapolis's UTC offset on a YYYY-MM-DD date, e.g. "-06:00" (or "-05:00" in summer time). */
export const centralUtcOffset = (date: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', timeZoneName: 'longOffset' })
    .formatToParts(new Date(`${date}T12:00:00Z`))
    .find((part) => part.type === 'timeZoneName')
    .value.replace('GMT', '');

/** Minneapolis's UTC offset on the event date, e.g. "-06:00". */
export const eventUtcOffset = computed(() => centralUtcOffset(eventDate()));

/** A session start time with its time zone; older sessions were saved without one. */
export const withOffset = (time: string) =>
  /(Z|[+-]\d\d:\d\d)$/.test(time)
    ? time
    : `${time.length === 16 ? `${time}:00` : time}${eventUtcOffset()}`;

const minnesotaTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/**
 * Formats an ISO 8601 datetime string (with or without a timezone offset) or a Date as a friendly
 * time in Minneapolis time, e.g. "9 AM" or "1:40 PM". Consistent across all browser timezones,
 * DST transitions, and SSR hydration.
 */
export function formatMinnesotaTime(value: string | Date | null | undefined): string {
  if (value == null || value === '') return '';
  const date =
    value instanceof Date
      ? value
      : new Date(/^\d{4}-\d{2}-\d{2}T/.test(value.trim()) ? withOffset(value.trim()) : value);
  if (!Number.isNaN(date.getTime())) {
    const parts = minnesotaTime.formatToParts(date);
    const hour = parts.find((part) => part.type === 'hour')?.value ?? '';
    const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
    const dayPeriod = parts.find((part) => part.type === 'dayPeriod')?.value ?? '';
    return minute === '00' ? `${hour} ${dayPeriod}` : `${hour}:${minute} ${dayPeriod}`;
  }
  return String(value).toLowerCase().includes('am') ? 'AM' : 'PM';
}

/** A moment as Minneapolis time on the event date, e.g. "2026-12-05T10:00:00-06:00". */
const inEventZone = (date: Date) => {
  const [hours, minutes] = eventUtcOffset().split(':').map(Number);
  const offset = (hours * 60 + Math.sign(hours) * minutes) * 60_000;
  return `${new Date(date.getTime() + offset).toISOString().slice(0, 19)}${eventUtcOffset()}`;
};

const HOUR = 3_600_000;
const MINUTE = 60_000;

/** Minutes attendees get between back-to-back talks until an admin sets it on Site settings. */
export const DEFAULT_TRAVEL_MINUTES = 5;
/** The most travel time Site settings allows, which the database rules also check. */
export const MAX_TRAVEL_MINUTES = 30;

/** The travel time admins set on Site settings, or the default while it's unset or not valid. */
export function travelMinutes(settings: Settings): number {
  const minutes = settings.travelMinutes;
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= MAX_TRAVEL_MINUTES
    ? minutes
    : DEFAULT_TRAVEL_MINUTES;
}

/** Talks have speakers; breaks like registration and lunch don't. */
const hasSpeakers = (session: Session) =>
  Object.values(session.speakers ?? {}).some((speaker) => !!speaker);

/**
 * A session runs one hour per block, or until the next session in its room (or the next session
 * for everyone) starts, whichever is sooner. A talk that runs right up to another talk, in any
 * room, ends `travelMinutes` sooner (an admin setting; see travelMinutes) so attendees can get to
 * the next one. Null if it has no start time.
 */
export function sessionEnd(
  session: Session,
  schedule: Session[],
  travelMinutes: number,
): Date | null {
  if (!session.startTime) return null;
  const start = new Date(withOffset(session.startTime)).getTime();
  if (isNaN(start)) return null;
  const sharesRoom = (other: Session) =>
    other.track === 'all' || session.track === 'all' || other.room === session.room;
  const nextStart = Math.min(
    ...schedule
      .filter((other) => other.$key !== session.$key && other.startTime && sharesRoom(other))
      .map((other) => new Date(withOffset(other.startTime)).getTime())
      .filter((time) => time > start),
  );
  const end = Math.min(start + (session.blocks || 1) * HOUR, nextStart);
  // Back-to-back talks leave attendees time to get to the next one. Breaks (registration, lunch)
  // keep their times, and a talk that runs into a break needs no gap.
  const backToBack =
    hasSpeakers(session) &&
    schedule.some(
      (other) =>
        other.$key !== session.$key &&
        other.startTime &&
        hasSpeakers(other) &&
        new Date(withOffset(other.startTime)).getTime() === end,
    );
  return new Date(backToBack ? end - travelMinutes * MINUTE : end);
}

const venue = {
  '@type': 'Place',
  name: environment.venueName,
  address: {
    '@type': 'PostalAddress',
    streetAddress: '46 S 11th St',
    addressLocality: 'Minneapolis',
    postalCode: '55403',
    addressRegion: 'MN',
    addressCountry: 'US',
  },
};

/** The last moment tickets are sold: 11:59pm Minneapolis time on the event date. */
export const ticketSalesEnd = computed(
  () => new Date(`${eventDate()}T23:59:59${eventUtcOffset()}`),
);

/**
 * Whether tickets are on sale at `now`: while `showRegister` (the admins' Site settings switch) is
 * on, through the end of the event day. After that the buttons and the ticket widget go away by
 * themselves, with no deploy needed.
 */
export function ticketsOnSaleAt(showRegister: boolean, now = Date.now()) {
  return showRegister && now <= ticketSalesEnd().getTime();
}

/**
 * A conference ticket is what gets you into any session, so sessions offer the same ticket. Worked
 * out on each call, since a server keeps running after ticket sales end.
 */
const tickets = (showRegister: boolean) =>
  ticketsOnSaleAt(showRegister) && {
    offers: {
      '@type': 'Offer',
      url: `https://www.eventbrite.com/e/${environment.eventbriteEventId}`,
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
    },
  };

const organizer = {
  '@type': 'Organization',
  name: 'GDG Twin Cities',
  url: 'https://gdg.community.dev/gdg-twin-cities/',
};

export const speakerUrl = (speaker: Speaker) =>
  `${environment.siteUrl}/speakers/${speaker.$key}/${slugify(speaker.name)}`;
export const sessionUrl = (session: Session) =>
  `${environment.siteUrl}/schedule/${session.$key}/${slugify(session.title)}`;

/**
 * The conference itself. Pages add to it (performer, subEvent); its identity stays the same. It
 * offers tickets while they're on sale (see ticketsOnSaleAt).
 */
export function conferenceEvent({ showRegister }: { showRegister: boolean }, extra: object = {}) {
  return {
    '@type': 'Event',
    '@id': EVENT_ID,
    name: `DevFestMN ${environment.year}`,
    url: environment.siteUrl,
    description: siteDescription(),
    image: [`${environment.siteUrl}${environment.socialImage}`],
    // Left out until the date is announced, so search engines don't list a guess.
    ...(eventDateAnnounced() && {
      startDate: `${eventDate()}T09:00:00${eventUtcOffset()}`,
      endDate: `${eventDate()}T17:00:00${eventUtcOffset()}`,
    }),
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: venue,
    organizer,
    ...tickets(showRegister),
    ...extra,
  };
}

export function personRef(speaker: Speaker) {
  return { '@type': 'Person', name: speaker.name, url: speakerUrl(speaker) };
}

/**
 * A session's abstract, or, for one without (breaks, lunch, a talk still awaiting its abstract), a
 * sentence built from what we do know, since search engines flag events that have no description.
 */
function sessionDescription(session: Session, performers: { name: string }[]) {
  const summary = session.description ? summarize(session.description, 500) : '';
  if (summary) return summary;
  const by = performers.length ? ` by ${performers.map((p) => p.name).join(', ')}` : '';
  const room = session.room ? ` in ${session.room}` : '';
  return `${session.title}${by}${room}, part of DevFestMN ${environment.year} at ${environment.venueName} in Minneapolis.`;
}

/**
 * One session, or null when it has no start time yet or the schedule isn't announced (`showSchedule`,
 * the admins' setting; search engines require a start time). `schedule` is
 * every public session, which with `travelMinutes` decides when this one ends. `speakers` looks up a speaker by key; only
 * published speakers are public. On its own page a session names the conference as its superEvent;
 * in the schedule it's already nested in the conference's subEvent list.
 */
export function sessionEvent(
  session: Session,
  schedule: Session[],
  speakers: (key: string) => Speaker | undefined,
  {
    showSchedule,
    showRegister,
    travelMinutes,
    standalone = false,
  }: { showSchedule: boolean; showRegister: boolean; travelMinutes: number; standalone?: boolean },
) {
  if (!showSchedule || !session.title || !session.startTime) return null;
  const end = sessionEnd(session, schedule, travelMinutes);
  const performers = Object.values<string>(session.speakers ?? {})
    .map(speakers)
    .filter((speaker) => speaker?.published && speaker.name)
    .map(personRef);
  return {
    '@type': 'Event',
    '@id': `${sessionUrl(session)}#event`,
    name: session.title,
    url: sessionUrl(session),
    description: sessionDescription(session, performers),
    image: [`${environment.siteUrl}${environment.socialImage}`],
    startDate: withOffset(session.startTime),
    ...(end && { endDate: inEventZone(end) }),
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    // Search engines want an address on the location itself, so a room repeats the venue's.
    location: session.room
      ? { '@type': 'Place', name: session.room, address: venue.address, containedInPlace: venue }
      : venue,
    ...(performers.length && { performer: performers }),
    organizer,
    ...tickets(showRegister),
    ...(standalone && { superEvent: conferenceEvent({ showRegister }) }),
  };
}

/** The admins' Site settings that decide what the schedule's structured data says. */
interface SiteSwitches {
  showSchedule: boolean;
  showRegister: boolean;
  travelMinutes: number;
}

/** Sessions with a start time, in schedule order; none until the schedule is announced. */
export function scheduledSessionEvents(
  sessions: Session[],
  speakers: (key: string) => Speaker | undefined,
  { showSchedule, showRegister, travelMinutes }: SiteSwitches,
) {
  // With its zone, so an older zoneless time sorts the same on the server (UTC) as in a browser.
  const start = (session: Session) => new Date(withOffset(session.startTime)).getTime();
  return (
    sessions
      // Dropped before sorting: a missing time compares as equal to every other, which would
      // leave the sessions either side of it unsorted.
      .filter((session) => session.startTime)
      .sort((a, b) => start(a) - start(b))
      .map((session) =>
        sessionEvent(session, sessions, speakers, { showSchedule, showRegister, travelMinutes }),
      )
      .filter(Boolean)
  );
}
