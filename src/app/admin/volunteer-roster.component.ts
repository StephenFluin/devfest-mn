import { Component, computed, DOCUMENT, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

import { environment } from '../../environments/environment';
import { RosterEntry, shiftTimes, shortDayLabel } from '../shared/volunteering';
import { CopyButtonComponent } from './copy-button.component';
import { VolunteerData } from './volunteer-data.service';

type SortBy = 'name' | 'signedUp';

/** Everyone on at least one Shift, with how to reach them and their Shifts. Prints as a table. */
@Component({
  template: `
    <div class="page-header no-print">
      <p class="muted">
        Everyone on at least one Shift.
        {{ data.roster().length }} {{ data.roster().length === 1 ? 'volunteer' : 'volunteers' }}.
      </p>
      <div class="actions">
        @if (data.allEmails()) {
          <app-copy-button
            [text]="data.allEmails()"
            caption="Copy all emails"
            label="Copy every volunteer's email"
          />
        }
        <button mat-stroked-button type="button" (click)="print()">Print</button>
      </div>
    </div>

    <h2 class="print-only">DevFestMN {{ year }} volunteers</h2>

    @if (data.roster().length) {
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th
                scope="col"
                class="text"
                [attr.aria-sort]="sortBy() === 'name' ? 'ascending' : null"
              >
                <button type="button" class="sort" (click)="sortBy.set('name')">Name</button>
              </th>
              <th scope="col" class="text">Email</th>
              <th scope="col" class="text">Phone</th>
              <th scope="col" class="text">Shifts</th>
              <th scope="col" class="text">Note</th>
              <th scope="col" [attr.aria-sort]="sortBy() === 'signedUp' ? 'ascending' : null">
                <button type="button" class="sort" (click)="sortBy.set('signedUp')">
                  Signed up
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            @for (entry of sorted(); track entry.key) {
              <tr>
                <td class="text name">{{ entry.name }}</td>
                <td class="text">{{ entry.email }}</td>
                <td class="text phone">{{ entry.phone }}</td>
                <td class="text">
                  <ul class="shifts">
                    @for (shift of entry.shifts; track shift.$key) {
                      <li>
                        {{ data.roleName(shift.role) }}
                        <span class="muted"
                          >· {{ shortDayLabel(shift.start) }}, {{ shiftTimes(shift) }}</span
                        >
                      </li>
                    }
                  </ul>
                </td>
                <td class="text note">{{ entry.note }}</td>
                <td>{{ entry.signedUpAt ? shortDayLabel(entry.signedUpAt) : '' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else if (data.loaded()) {
      <div class="card empty">
        <h3>No volunteers yet</h3>
        <p class="muted">People show up here once they're on a Shift.</p>
      </div>
    }
  `,
  styles: `
    .page-header {
      margin-top: 0;
      align-items: center;
    }
    .sort {
      all: unset;
      cursor: pointer;
      font: inherit;
    }
    .sort:hover {
      text-decoration: underline;
    }
    th[aria-sort] .sort::after {
      content: ' ↓';
    }
    .shifts {
      list-style: none;
      margin: 0;
      padding: 0;
      white-space: nowrap;
    }
    /* Outranks the admin's table.data .text, which lets text wrap. */
    table.data td.text.name,
    table.data td.text.phone {
      white-space: nowrap;
    }
    .note {
      min-width: 16ch;
      max-width: 40ch;
    }
    .print-only {
      display: none;
    }
    @media print {
      .print-only {
        display: block;
      }
      .sort::after {
        content: none !important;
      }
    }
  `,
  imports: [MatButtonModule, CopyButtonComponent],
})
export class VolunteerRosterComponent {
  data = inject(VolunteerData);
  private document = inject(DOCUMENT);
  readonly year = environment.year;
  readonly shiftTimes = shiftTimes;

  sortBy = signal<SortBy>('name');

  sorted = computed(() => {
    const entries = this.data.roster();
    if (this.sortBy() === 'name') return entries;
    return [...entries].sort((a, b) => signedUp(a) - signedUp(b));
  });

  readonly shortDayLabel = shortDayLabel;

  print() {
    this.document.defaultView?.print();
  }
}

/** When someone first signed up; people added before timestamps sort last. */
const signedUp = (entry: RosterEntry) => entry.signedUpAt ?? Number.MAX_SAFE_INTEGER;
