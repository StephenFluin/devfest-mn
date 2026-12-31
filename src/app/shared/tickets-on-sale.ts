import { computed, inject } from '@angular/core';
import { DataService } from './data.service';
import { ticketsOnSaleAt } from './event-data';
import { tickingClock } from './server-clock';

/**
 * Whether to show ticket buttons and the ticket widget: while the admins' `showRegister` setting is
 * on, until the end of the event day (see ticketsOnSaleAt). Server and browser agree on the time
 * part, so hydration sees the page the server sent. Must be called in an injection context.
 */
export function ticketsOnSale() {
  const ds = inject(DataService);
  const now = tickingClock();
  return computed(() => ticketsOnSaleAt(ds.showRegister(), now()));
}
