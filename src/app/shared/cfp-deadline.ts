import { afterNextRender, computed, inject, signal, Signal } from '@angular/core';
import { DataService, type Settings } from './data.service';
import { centralUtcOffset } from './event-data';
import { tickingClock } from './server-clock';

/**
 * Submissions close at 11:59pm Central on `cfpCloses`, which admins set on Site settings. Null
 * while it's unset, which is how a new year starts until the call for speakers is announced.
 */
export function cfpDeadline(cfpCloses: string | undefined): Date | null {
  return cfpCloses ? new Date(`${cfpCloses}T23:59:59${centralUtcOffset(cfpCloses)}`) : null;
}

/** Not announced yet (no close date), open, or closed (past the close date). */
export type CfpState = 'unannounced' | 'open' | 'closed';

export function cfpStateAt(settings: Settings, now = Date.now()): CfpState {
  const deadline = cfpDeadline(settings.cfpCloses);
  if (!deadline) return 'unannounced';
  return now <= deadline.getTime() ? 'open' : 'closed';
}

/**
 * The call for speakers' state, agreed between server and browser: both start from the server's
 * settings and clock, then follow the live settings and the browser's clock. Must be called in an
 * injection context.
 */
export function cfpState(): Signal<CfpState> {
  const ds = inject(DataService);
  const now = tickingClock();
  return computed(() => cfpStateAt(ds.settings(), now()));
}

/**
 * "12 days left", "Last day", or null once closed. Worked out in the browser only, so a cached
 * server-rendered page never shows a stale count. Must be called in an injection context.
 */
export function cfpCountdown(): Signal<string | null> {
  const ds = inject(DataService);
  const rendered = signal(false);
  afterNextRender(() => rendered.set(true));
  return computed(() => {
    const deadline = cfpDeadline(ds.cfpCloses());
    if (!rendered() || !deadline) return null;
    const msLeft = deadline.getTime() - Date.now();
    if (msLeft < 0) return null;
    const days = Math.floor(msLeft / 86_400_000);
    return days === 0 ? 'Last day to submit' : `${days} ${days === 1 ? 'day' : 'days'} left`;
  });
}
