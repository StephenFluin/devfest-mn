import { computed, signal } from '@angular/core';
import { environment } from '../../environments/environment';

/**
 * The day of the conference, which admins set on Site settings (/admin/settings). It's the same for
 * everyone, so it's one value for the whole app rather than something each page looks up: the
 * browser fills it in from the settings it reads (DataService), and the server before each request
 * (src/server.ts). Read in a template, computed or effect, it updates when an admin changes it.
 */
const saved = signal<string | undefined>(undefined);

/** Fills in the date saved on Site settings (YYYY-MM-DD); anything else counts as not set yet. */
export function useEventDate(date: string | undefined) {
  saved.set(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined);
}

/** DevFestMN's usual day, the first Saturday in December, as YYYY-MM-DD. */
export function usualEventDate(year: string): string {
  const firstWeekday = new Date(`${year}-12-01T12:00:00Z`).getUTCDay();
  return `${year}-12-0${7 - firstWeekday}`;
}

/** Whether an admin has set the date. Until then, pages say it's to be announced. */
export const eventDateAnnounced = computed(() => !!saved());

/**
 * The event date, as YYYY-MM-DD. Until an admin sets it, this is the usual day, so session times and
 * the ticket cutoff can still be worked out; check eventDateAnnounced before showing it to anyone.
 */
export const eventDate = computed(() => saved() ?? usualEventDate(environment.year));

const ordinal = (day: number) => {
  const suffix = { one: 'st', two: 'nd', few: 'rd', other: 'th' };
  return `${day}${suffix[new Intl.PluralRules('en-US', { type: 'ordinal' }).select(day)]}`;
};

/** The event date in words, e.g. "Saturday, December 4th", to follow "on" in a sentence. */
export const eventDateDisplay = computed(() => {
  if (!eventDateAnnounced()) return 'a date to be announced';
  const date = new Date(`${eventDate()}T12:00:00Z`);
  const part = (options: Intl.DateTimeFormatOptions) =>
    date.toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });
  return `${part({ weekday: 'long' })}, ${part({ month: 'long' })} ${ordinal(date.getUTCDate())}`;
});

/** The event date with its year, e.g. "Saturday, December 4th, 2027". */
export const eventDateWithYear = computed(() =>
  eventDateAnnounced() ? `${eventDateDisplay()}, ${environment.year}` : eventDateDisplay(),
);

/** One sentence on what the conference is, for search engines, calendars and AI assistants. */
export const siteDescription = computed(
  () =>
    `DevFestMN ${environment.year} is a one-day Twin Cities developer conference on ` +
    `${eventDateDisplay()}, covering AI agents, engineering, design, and the business of software.`,
);
