import { ticketsOnSaleAt } from './event-data';
import { serverAgreedClock } from './server-clock';

/**
 * Whether to show ticket buttons and the ticket widget, agreed between server and browser: on
 * while `showRegister` is set, until the end of the event day (see ticketsOnSaleAt).
 */
export function ticketsOnSale() {
  return serverAgreedClock('ticketsOnSale', () => ticketsOnSaleAt(), ticketsOnSaleAt());
}
