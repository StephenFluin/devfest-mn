import { environment } from '../../environments/environment';
import { withOffset } from './event-data';

/** The date in Minneapolis at a moment, as YYYY-MM-DD. */
const minneapolisDate = (now: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(now));

/**
 * On the event day, the schedule time slot happening now: the latest start time that has begun,
 * e.g. the 1:20 slot at 1:33. Undefined on any other day, or before the first session starts.
 */
export function currentSlot(startTimes: string[], now = Date.now()): string | undefined {
  if (minneapolisDate(now) !== environment.eventDate) return undefined;
  let current: string | undefined;
  let currentStart = -Infinity;
  for (const time of startTimes) {
    const start = Date.parse(withOffset(time));
    if (start <= now && start > currentStart) {
      current = time;
      currentStart = start;
    }
  }
  return current;
}
