import { inject } from '@angular/core';
import { CanMatchFn, Routes } from '@angular/router';
import { AuthService } from '../realtime-data/auth.service';
import { DataService } from '../shared/data.service';
import { confirmLeavingUnsaved } from '../shared/unsaved-changes';
import { adminStartPage } from './page-stages';

/**
 * The database rules are what actually protect admin data; this keeps non-admins from loading
 * the admin pages at all. Returning false (not a redirect) lets /admin fall through to the home
 * page, which shows the login button.
 */
const isAdmin: CanMatchFn = () => inject(AuthService).checkAdmin();

export const AdminRoutes: Routes = [
  {
    path: '',
    pathMatch: 'prefix',
    children: [
      {
        path: '',
        loadComponent: () => import('./admin.component').then((m) => m.AdminComponent),
        children: [
          // /admin opens on ticket sales until the event, if there are any, or on the site settings.
          // This has to come first: the guarded group below has an empty path, so for admins it
          // would otherwise match /admin with no page to show.
          {
            path: '',
            pathMatch: 'full',
            redirectTo: () => adminStartPage(inject(DataService)),
          },
          // Not guarded: it tells non-admins they aren't one yet.
          {
            path: 'settings',
            loadComponent: () =>
              import('./site-settings.component').then((m) => m.SiteSettingsComponent),
          },
          {
            path: '',
            canMatch: [isAdmin],
            children: [
              {
                path: 'sessions',
                loadComponent: () =>
                  import('./sessions-admin.component').then((m) => m.SessionsAdminComponent),
              },
              {
                path: 'speakers',
                pathMatch: 'full',
                loadComponent: () =>
                  import('./speakers-admin.component').then((m) => m.SpeakersAdminComponent),
              },
              {
                path: 'schedule',
                loadComponent: () =>
                  import('./schedule-admin.component').then((m) => m.ScheduleAdminComponent),
              },
              {
                path: 'proposals',
                pathMatch: 'full',
                loadComponent: () =>
                  import('./proposals.component').then((m) => m.ProposalsComponent),
              },
              {
                path: 'proposals/results',
                loadComponent: () =>
                  import('./proposal-results.component').then((m) => m.ProposalResultsComponent),
              },
              {
                path: 'proposals/send',
                loadComponent: () =>
                  import('./proposal-send.component').then((m) => m.ProposalSendComponent),
              },
              {
                path: 'edit-log',
                loadComponent: () => import('./edit-log.component').then((m) => m.EditLogComponent),
              },
              {
                path: 'speakers/:id/edit',
                canDeactivate: [confirmLeavingUnsaved],
                loadComponent: () =>
                  import('./speaker-edit.component').then((m) => m.SpeakerEditComponent),
              },
              {
                path: 'sessions/:id/edit',
                canDeactivate: [confirmLeavingUnsaved],
                loadComponent: () =>
                  import('./session-edit.component').then((m) => m.SessionEditComponent),
              },
              {
                path: 'sessions/:id/edit/:time/:room',
                canDeactivate: [confirmLeavingUnsaved],
                loadComponent: () =>
                  import('./session-edit.component').then((m) => m.SessionEditComponent),
              },
              {
                path: 'admins',
                loadComponent: () => import('./admins.component').then((m) => m.AdminsComponent),
              },
              {
                path: 'rooms',
                loadComponent: () => import('./rooms.component').then((m) => m.RoomsComponent),
              },
              {
                path: 'sponsors',
                canDeactivate: [confirmLeavingUnsaved],
                loadComponent: () =>
                  import('./sponsors-admin.component').then((m) => m.SponsorsAdminComponent),
              },
              {
                path: 'session-report',
                loadComponent: () =>
                  import('./session-report.component').then((m) => m.SessionReportComponent),
              },
              {
                path: 'reports',
                loadComponent: () => import('./reports.component').then((m) => m.ReportsComponent),
              },
              {
                path: 'burndown',
                loadComponent: () =>
                  import('./burndown.component').then((m) => m.BurndownComponent),
              },
              {
                path: 'utm-funnel',
                loadComponent: () =>
                  import('./utm-funnel.component').then((m) => m.UtmFunnelComponent),
              },
              {
                path: 'campaigns',
                loadComponent: () =>
                  import('./campaigns.component').then((m) => m.CampaignsComponent),
              },
              {
                path: 'volunteers',
                loadComponent: () =>
                  import('./volunteers.component').then((m) => m.VolunteersComponent),
                children: [
                  { path: '', pathMatch: 'full', redirectTo: 'shifts' },
                  {
                    path: 'shifts',
                    loadComponent: () =>
                      import('./volunteer-shifts.component').then(
                        (m) => m.VolunteerShiftsComponent,
                      ),
                  },
                  {
                    path: 'schedule',
                    loadComponent: () =>
                      import('./volunteer-schedule.component').then(
                        (m) => m.VolunteerScheduleComponent,
                      ),
                  },
                  {
                    path: 'roster',
                    loadComponent: () =>
                      import('./volunteer-roster.component').then(
                        (m) => m.VolunteerRosterComponent,
                      ),
                  },
                ],
              },
              {
                path: 'events',
                loadComponent: () => import('./events.component').then((m) => m.EventsComponent),
              },
            ],
          },
          // Pages someone can't open (or that don't exist, like the old /admin/overview) go to the
          // site settings, not /admin, which for a non-admin before the event would loop through
          // ticket sales.
          { path: '**', redirectTo: 'settings' },
        ],
      },
    ],
  },
];

export default AdminRoutes;
