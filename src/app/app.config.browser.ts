import { ApplicationConfig, isDevMode, mergeApplicationConfig } from '@angular/core';

import { appConfig } from './app.config';
import { provideDeferredCrashlytics } from './crashlytics';

/**
 * The app as it runs in the browser. Crashlytics is left out of server rendering, and of `ng serve`
 * so local development doesn't report errors. In production it is loaded lazily after page load so
 * Crashlytics and OpenTelemetry stay out of the initial JS bundle.
 */
export const browserConfig: ApplicationConfig = isDevMode()
  ? appConfig
  : mergeApplicationConfig(appConfig, {
      providers: [provideDeferredCrashlytics()],
    });
