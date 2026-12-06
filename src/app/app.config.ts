import { ApplicationConfig, inject, provideZonelessChangeDetection } from '@angular/core';
import { provideClientHydration, withIncrementalHydration } from '@angular/platform-browser';
import {
  provideRouter,
  RedirectCommand,
  Router,
  withNavigationErrorHandler,
  withRouterConfig,
} from '@angular/router';
import MainRoutes from './app.routes';
import { provideHttpClient } from '@angular/common/http';
import { reloadIfStale } from './stale-deploy';

export const appConfig: ApplicationConfig = {
  providers: [
    // 'computed' keeps browser history intact when someone chooses to stay on a page after Back.
    provideRouter(
      MainRoutes,
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
      // A page open from before a deploy can't load the new build's routes: load the page it was
      // going to afresh. Staying put meanwhile (a redirect to here) keeps the router from also
      // throwing the error, so it isn't reported as a crash.
      withNavigationErrorHandler((navigation) => {
        if (reloadIfStale(navigation.error, navigation.url)) {
          const router = inject(Router);
          return new RedirectCommand(router.parseUrl(router.url));
        }
        return undefined;
      }),
    ),
    provideClientHydration(withIncrementalHydration()),
    provideZonelessChangeDetection(),
    provideHttpClient(),
  ],
};
