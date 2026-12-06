import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isStaleChunkError, reloadIfStale } from './stale-deploy';

describe('isStaleChunkError', () => {
  it("recognizes each browser's failed dynamic import and a failed @defer load", () => {
    expect(isStaleChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(
      isStaleChunkError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://devfest.mn/chunk-ABC.js',
        ),
      ),
    ).toBe(true);
    expect(isStaleChunkError(new TypeError('error loading dynamically imported module'))).toBe(
      true,
    );
    expect(isStaleChunkError(new Error('NG0750'))).toBe(true);
    expect(isStaleChunkError('Importing a module script failed.')).toBe(true);
  });

  it('leaves other errors alone', () => {
    expect(isStaleChunkError(new Error('NG0500'))).toBe(false);
    expect(isStaleChunkError(new TypeError("Cannot read properties of null (reading 'x')"))).toBe(
      false,
    );
    expect(isStaleChunkError(undefined)).toBe(false);
    expect(isStaleChunkError({ code: 'auth/popup-blocked' })).toBe(false);
  });
});

describe('reloadIfStale', () => {
  const stale = new TypeError('Importing a module script failed.');
  let reload: ReturnType<typeof vi.fn>;
  let assign: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    sessionStorage.clear();
    reload = vi.fn();
    assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload, assign });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('loads the page it was going to, or this page, for a stale-build error', () => {
    expect(reloadIfStale(stale, '/schedule')).toBe(true);
    expect(assign).toHaveBeenCalledWith('/schedule');
    sessionStorage.clear();
    expect(reloadIfStale(stale)).toBe(true);
    expect(reload).toHaveBeenCalled();
  });

  it('does nothing for other errors', () => {
    expect(reloadIfStale(new Error('NG0500'))).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("doesn't reload again within a minute, so a broken deploy can't loop", () => {
    vi.useFakeTimers();
    expect(reloadIfStale(stale)).toBe(true);
    vi.advanceTimersByTime(30_000);
    expect(reloadIfStale(stale)).toBe(false);
    vi.advanceTimersByTime(31_000);
    expect(reloadIfStale(stale)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
