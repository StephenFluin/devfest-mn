/**
 * After a deploy, a page that was already open still points at the previous build's lazy-loaded
 * files, which no longer exist. Opening a route or a @defer block then fails to load its code. The
 * fix is to load the page again, which picks up the new build.
 */

/** How the browsers word a failed dynamic import, and Angular's code for a failed @defer load. */
const STALE_CHUNK = [
  /Importing a module script failed/i, // Safari
  /Failed to fetch dynamically imported module/i, // Chrome, Edge
  /error loading dynamically imported module/i, // Firefox
  /\bNG0?750\b/, // Angular: a @defer block's dependencies failed to load
];

/** Whether `error` means this page's build is out of date (see the file comment). */
export function isStaleChunkError(error: unknown): boolean {
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error || (error && typeof error === 'object' && 'message' in error)
        ? String((error as { message: unknown }).message)
        : '';
  return STALE_CHUNK.some((pattern) => pattern.test(message));
}

const RELOADED_AT = 'stale-deploy-reloaded-at';

/** Don't reload again within this long, so a deploy that's actually broken can't loop forever. */
const RELOAD_GUARD_MS = 60_000;

/**
 * Loads `url` (default: this page) fresh if `error` is a stale-build error and the page hasn't just
 * been reloaded for one. Returns true when it's reloading, so the caller can drop the error rather
 * than report it.
 */
export function reloadIfStale(error: unknown, url?: string): boolean {
  if (typeof window === 'undefined' || !isStaleChunkError(error)) return false;
  try {
    const last = Number(sessionStorage.getItem(RELOADED_AT)) || 0;
    if (Date.now() - last < RELOAD_GUARD_MS) return false;
    sessionStorage.setItem(RELOADED_AT, String(Date.now()));
  } catch {
    // With storage blocked there's no way to tell a fresh failure from a reload loop, so report it.
    return false;
  }
  if (url) {
    window.location.assign(url);
  } else {
    window.location.reload();
  }
  return true;
}
