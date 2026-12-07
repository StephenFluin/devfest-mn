import { computed, inject } from '@angular/core';
import { DataService } from './data.service';
import { serverAgreedClock } from './server-clock';
import { volunteerSignUpsClose } from './volunteering';

/**
 * Whether Volunteers can sign up at /volunteer: while the admins' Site settings switch is on, until
 * the end of the event day (see volunteerSignUpsOpenAt). Server and browser agree on the time part,
 * so hydration sees the page the server sent. Must be called in an injection context.
 */
export function volunteerSignUpsOpen() {
  const ds = inject(DataService);
  const beforeClose = () => Date.now() <= volunteerSignUpsClose.getTime();
  const notClosed = serverAgreedClock('volunteerSignUpsNotClosed', beforeClose, beforeClose());
  return computed(() => ds.volunteerSignUpsSwitch() && notClosed());
}
