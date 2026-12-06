import { computed, inject } from '@angular/core';
import { DataService } from './data.service';
import { ticketSalesEnd } from './event-data';
import { serverAgreedClock } from './server-clock';

/**
 * Whether to show ticket buttons and the ticket widget: while the admins' `showRegister` setting is
 * on, until the end of the event day (see ticketsOnSaleAt). Server and browser agree on the time
 * part, so hydration sees the page the server sent. Must be called in an injection context.
 */
export function ticketsOnSale() {
  const ds = inject(DataService);
  const beforeSalesEnd = () => Date.now() <= ticketSalesEnd.getTime();
  const salesOpen = serverAgreedClock('ticketSalesOpen', beforeSalesEnd, beforeSalesEnd());
  return computed(() => ds.showRegister() && salesOpen());
}
