import { describe, expect, it, vi } from 'vitest';
import { DeferredErrorReporter, ErrorReporter } from './crashlytics';

describe('DeferredErrorReporter', () => {
  it('buffers early errors, starts loading once, and flushes them in order', async () => {
    const reported: unknown[] = [];
    let resolveLoad!: (reporter: ErrorReporter) => void;
    const load = vi.fn(
      () =>
        new Promise<ErrorReporter>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const deferred = new DeferredErrorReporter(load);
    const err1 = new Error('first');
    const err2 = new Error('second');
    const err3 = new Error('third');

    deferred.report(err1);
    deferred.report(err2);
    expect(load).toHaveBeenCalledTimes(1);
    expect(reported).toEqual([]);

    resolveLoad((error) => reported.push(error));
    await deferred.start();
    expect(reported).toEqual([err1, err2]);

    deferred.report(err3);
    expect(reported).toEqual([err1, err2, err3]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('caps buffered errors and allows retrying if loading fails transiently', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reported: unknown[] = [];
    const load = vi
      .fn<() => Promise<ErrorReporter>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce((error) => reported.push(error));

    const deferred = new DeferredErrorReporter(load);
    for (let i = 0; i < 25; i++) {
      deferred.report(`err-${i}`);
    }
    await deferred.start();
    expect(reported).toEqual([]);

    // Next attempt retries and flushes the 20 capped errors.
    await deferred.start();
    expect(load).toHaveBeenCalledTimes(2);
    expect(reported.length).toBe(20);
    expect(reported[0]).toBe('err-0');
    expect(reported[19]).toBe('err-19');
    warn.mockRestore();
  });

  it('drops buffered errors and skips reporting after destroy()', async () => {
    const reported: unknown[] = [];
    let resolveLoad!: (reporter: ErrorReporter) => void;
    const deferred = new DeferredErrorReporter(
      () =>
        new Promise<ErrorReporter>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    deferred.report(new Error('before-destroy'));
    deferred.destroy();
    resolveLoad((error) => reported.push(error));
    await deferred.start();
    deferred.report(new Error('after-destroy'));
    expect(reported).toEqual([]);
  });
});
