import {
  afterNextRender,
  DestroyRef,
  inject,
  makeStateKey,
  PLATFORM_ID,
  signal,
  Signal,
  TransferState,
} from '@angular/core';
import { isPlatformServer } from '@angular/common';

/**
 * A value that depends on the current time, such as whether the CFP is open. The server works it out
 * when it renders the page and hands its answer to the browser, so hydration sees the page the
 * server sent. The browser then works it out from its own clock, which matters when the page was
 * prerendered at build time or the moment passed since. Must be called in an injection context.
 */
export function serverAgreedClock<T>(key: string, compute: () => T, fallback: T): Signal<T> {
  const transferState = inject(TransferState);
  const stateKey = makeStateKey<T>(key);
  const value = signal(fallback);
  if (isPlatformServer(inject(PLATFORM_ID))) {
    value.set(compute());
    transferState.set(stateKey, value());
  } else {
    value.set(transferState.get(stateKey, fallback));
    afterNextRender(() => value.set(compute()));
  }
  return value.asReadonly();
}

/**
 * The current time in ms, for things that change at a moment while the page is open, such as a
 * session's reviews opening when it starts. Starts from the server's time so hydration sees the
 * page the server sent, then follows the browser's clock, updating every half minute. Must be
 * called in an injection context.
 */
export function tickingClock(): Signal<number> {
  const transferState = inject(TransferState);
  const destroyRef = inject(DestroyRef);
  const stateKey = makeStateKey<number>('now');
  const now = signal(Date.now());
  if (isPlatformServer(inject(PLATFORM_ID))) {
    transferState.set(stateKey, now());
  } else {
    now.set(transferState.get(stateKey, now()));
    afterNextRender(() => {
      now.set(Date.now());
      const timer = setInterval(() => now.set(Date.now()), 30_000);
      destroyRef.onDestroy(() => clearInterval(timer));
    });
  }
  return now.asReadonly();
}
