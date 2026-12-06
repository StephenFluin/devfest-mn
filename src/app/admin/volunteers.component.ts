import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { VolunteerData } from './volunteer-data.service';

/**
 * The Volunteers section: Roles and their Shifts, the volunteer schedule, and the roster, as tabs
 * that share one VolunteerData.
 */
@Component({
  template: `
    <div class="page-header no-print">
      <div>
        <h2>Volunteers</h2>
        <p class="muted">
          Set up the Roles the event needs and their Shifts, see who's on each, and copy emails to
          write to them.
        </p>
      </div>
    </div>
    <nav class="tabs no-print" aria-label="Volunteers">
      @for (tab of tabs; track tab.path) {
        <a [routerLink]="tab.path" routerLinkActive="active" ariaCurrentWhenActive="page">{{
          tab.label
        }}</a>
      }
    </nav>
    @if (data.failed()) {
      <p class="notice warn" role="alert">Couldn't load volunteers. Try reloading the page.</p>
    }
    <router-outlet />
  `,
  styles: `
    .tabs {
      display: flex;
      gap: 4px;
      margin-bottom: var(--admin-gap);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      overflow-x: auto;
    }
    .tabs a {
      padding: 10px 16px;
      border-bottom: 3px solid transparent;
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-surface-variant) !important;
      text-decoration: none !important;
      white-space: nowrap;
    }
    .tabs a:hover {
      color: var(--mat-sys-on-surface) !important;
    }
    .tabs a.active {
      color: var(--mat-sys-primary) !important;
      border-bottom-color: var(--mat-sys-primary);
    }
  `,
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  providers: [VolunteerData],
})
export class VolunteersComponent {
  data = inject(VolunteerData);
  readonly tabs = [
    { path: 'shifts', label: 'Shifts' },
    { path: 'schedule', label: 'Schedule' },
    { path: 'roster', label: 'Roster' },
  ];
}
