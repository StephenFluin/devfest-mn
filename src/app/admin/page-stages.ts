import { environment } from '../../environments/environment';
import type { Session } from '../shared/data.service';
import { eventUtcOffset } from '../shared/event-data';
import { eventDate } from '../shared/event-date';

// When each admin page that isn't useful all year joins the admin menu. They follow the year's data
// and date, so there's nothing to switch, and every page still opens for anyone with its address.

/** The parts of DataService that decide it. */
interface StageData {
  showRegister: () => boolean;
  sellsWithStripe: () => boolean;
  schedule: () => Session[];
  cfpCloses: () => string | undefined;
}

/** Midnight in Minneapolis at the start of the event day. */
export const eventDayStart = () => Date.parse(`${eventDate()}T00:00:00${eventUtcOffset()}`);

/** From the event day on: attendees can only review sessions once they start. */
export const eventHasCome = (now: number) => now >= eventDayStart();

/** Once the call for speakers has a close date, which is what opens it, and after it closes. */
export const cfpAnnounced = (ds: StageData) => !!ds.cfpCloses();

/** Once there's a session, published or not, to put in a room and on the schedule. */
export const hasSessions = (ds: StageData) => ds.schedule().length > 0;

/** While the site sells tickets, there are sales to credit to campaigns and sources. */
export const sellingTickets = (ds: StageData) => ds.showRegister();

/**
 * Whether the year has ticket sales to chart: from its Eventbrite event, once there is one, or from
 * the site's own Stripe checkout.
 */
export const hasTicketSales = (ds: StageData, eventId = environment.eventbriteEventId) =>
  !!eventId || (ds.showRegister() && ds.sellsWithStripe());

/** The page /admin opens: ticket sales until the event, if there are any, or the site settings. */
export const adminStartPage = (
  ds: StageData,
  now = Date.now(),
  eventId = environment.eventbriteEventId,
) => (hasTicketSales(ds, eventId) && !eventHasCome(now) ? 'burndown' : 'settings');
