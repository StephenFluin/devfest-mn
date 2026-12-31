import {
  createEnvironmentInjector,
  DestroyRef,
  EnvironmentInjector,
  EnvironmentProviders,
  ErrorHandler,
  inject,
  InjectionToken,
  makeEnvironmentProviders,
  provideEnvironmentInitializer,
} from '@angular/core';
import { FIREBASE_APP } from './realtime-data/firebase';
import { reloadIfStale } from './stale-deploy';

const MAX_BUFFERED_ERRORS = 20;

export type ErrorReporter = (error: unknown) => void;

/**
 * Buffers uncaught errors that happen before Crashlytics finishes loading, then flushes them in
 * order once the lazy Crashlytics chunk is ready. Any error reported before the idle timer fires
 * starts loading Crashlytics immediately so startup failures aren't missed.
 */
export class DeferredErrorReporter {
  private reporter: ErrorReporter | null = null;
  private loading: Promise<void> | null = null;
  private buffer: unknown[] = [];
  private destroyed = false;

  constructor(private load: () => Promise<ErrorReporter | null>) {}

  /** Starts loading Crashlytics (once). Safe to call from both the idle hook and early errors. */
  start(): Promise<void> {
    if (this.destroyed || this.reporter) return Promise.resolve();
    return (this.loading ??= this.load()
      .then((reporter) => {
        if (this.destroyed || !reporter) return;
        this.reporter = reporter;
        const pending = this.buffer.splice(0);
        for (const error of pending) {
          reporter(error);
        }
      })
      .catch((err) => {
        this.loading = null;
        console.warn('Unable to load Crashlytics', err);
      }));
  }

  /** Records an error now if Crashlytics is loaded, or buffers it and starts loading immediately. */
  report(error: unknown) {
    if (this.destroyed) return;
    if (this.reporter) {
      this.reporter(error);
      return;
    }
    if (this.buffer.length < MAX_BUFFERED_ERRORS) {
      this.buffer.push(error);
    }
    void this.start();
  }

  destroy() {
    this.destroyed = true;
    this.buffer.length = 0;
  }
}

/** Runs `fn` once the page has finished loading and the browser is idle (or after 3s). */
export function scheduleAfterLoad(fn: () => void): () => void {
  let cancelled = false;
  let idleId: number | undefined;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    if (!cancelled) fn();
  };
  const onLoad = () => {
    if (cancelled) return;
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(run, { timeout: 3000 });
    } else {
      timeoutId = setTimeout(run, 1);
    }
  };
  if (document.readyState === 'complete') {
    onLoad();
  } else {
    window.addEventListener('load', onLoad, { once: true });
  }
  return () => {
    cancelled = true;
    window.removeEventListener('load', onLoad);
    if (idleId !== undefined) window.cancelIdleCallback?.(idleId);
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  };
}

const DEFERRED_CRASHLYTICS = new InjectionToken<DeferredErrorReporter>('DeferredCrashlytics');

/**
 * Reports uncaught Angular errors to Crashlytics (once loaded) and still logs them to the console,
 * as Angular's own handler does.
 */
class ReportingErrorHandler extends ErrorHandler {
  private reporter = inject(DEFERRED_CRASHLYTICS);

  override handleError(error: unknown) {
    // A @defer block from an older build (see stale-deploy.ts): load the new build instead.
    if (reloadIfStale(error)) return;
    super.handleError(error);
    this.reporter.report(error);
  }
}

/**
 * Lazily loads Firebase Crashlytics (and its OpenTelemetry breadcrumbs) after the page has loaded
 * and is idle, keeping ~200 KB out of the initial JS bundle. Errors thrown before it loads are
 * buffered and flushed as soon as Crashlytics initializes.
 */
export function provideDeferredCrashlytics(): EnvironmentProviders {
  return makeEnvironmentProviders([
    {
      provide: DEFERRED_CRASHLYTICS,
      useFactory: () => {
        const app = inject(FIREBASE_APP);
        const parentInjector = inject(EnvironmentInjector);
        const destroyRef = inject(DestroyRef);
        let destroyed = false;

        // Capture global browser errors before Crashlytics's own listeners are loaded.
        const onWindowError = (event: ErrorEvent) => {
          reporter.report(event.error ?? event.message);
        };
        const onUnhandledRejection = (event: PromiseRejectionEvent) => {
          reporter.report(event.reason);
        };
        const removeEarlyListeners = () => {
          window.removeEventListener('error', onWindowError);
          window.removeEventListener('unhandledrejection', onUnhandledRejection);
        };
        window.addEventListener('error', onWindowError);
        window.addEventListener('unhandledrejection', onUnhandledRejection);

        const reporter = new DeferredErrorReporter(async () => {
          const [{ all, breadcrumbs, getCrashlytics, recordError }, { provideCrashlytics }] =
            await Promise.all([
              import('firebase/crashlytics'),
              import('firebase/crashlytics/angular'),
            ]);
          if (destroyed) return null;
          // Hand global error listening over to Crashlytics before initializing it.
          removeEarlyListeners();
          const options = { features: [breadcrumbs({ capture: all() })] };
          const crashlytics = getCrashlytics(app, options);
          // Run provideCrashlytics in a child environment injector to wire route tracking
          // (parameterized paths like /speakers/:id/:slug) without replacing the root ErrorHandler.
          const child = createEnvironmentInjector(
            [provideCrashlytics(() => app, options)],
            parentInjector,
          );
          destroyRef.onDestroy(() => child.destroy());
          return (error: unknown) => recordError(crashlytics, error);
        });

        const cancelSchedule = scheduleAfterLoad(() => void reporter.start());
        destroyRef.onDestroy(() => {
          destroyed = true;
          cancelSchedule();
          removeEarlyListeners();
          reporter.destroy();
        });
        return reporter;
      },
    },
    { provide: ErrorHandler, useClass: ReportingErrorHandler },
    provideEnvironmentInitializer(() => {
      // Eagerly instantiate the lightweight buffer + idle scheduler without importing Crashlytics.
      inject(DEFERRED_CRASHLYTICS);
    }),
  ]);
}
