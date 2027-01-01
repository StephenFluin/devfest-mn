import { computed, inject, Signal } from '@angular/core';
import { DataService, type Settings } from './data.service';
import { centralUtcOffset } from './event-data';
import { eventDate } from './event-date';
import { tickingClock } from './server-clock';

/** The Monday of the week a YYYY-MM-DD date is in. Weeks run Monday to Sunday. */
export function mondayOf(date: string): string {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/**
 * The day (YYYY-MM-DD) the home page starts showing directions, parking, and how to find the rooms.
 * Admins set it on Site settings; until then it's the Monday of the event's week, and follows the
 * event date.
 */
export const venueDetailsDate = (settings: Settings) =>
  settings.venueDetailsFrom ?? mondayOf(eventDate());

export function showsVenueDetailsAt(settings: Settings, now = Date.now()): boolean {
  const date = venueDetailsDate(settings);
  return now >= new Date(`${date}T00:00:00${centralUtcOffset(date)}`).getTime();
}

/**
 * Whether the home page shows how to get to the venue, agreed between server and browser. Must be
 * called in an injection context.
 */
export function showsVenueDetails(): Signal<boolean> {
  const ds = inject(DataService);
  const now = tickingClock();
  return computed(() => showsVenueDetailsAt(ds.settings(), now()));
}
