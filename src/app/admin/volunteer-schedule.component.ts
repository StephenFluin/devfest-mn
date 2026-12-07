import { Component, computed, DOCUMENT, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import { environment } from '../../environments/environment';
import { clashes, Shift, shiftsByDay, shiftTimes, volunteerKey } from '../shared/volunteering';
import { CopyButtonComponent } from './copy-button.component';
import { VolunteerData } from './volunteer-data.service';

interface AddDraft {
  shift: string;
  email: string;
  name: string;
  phone: string;
  /** Why the Admin is being asked to confirm, once they've been asked. */
  confirming?: string[];
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Every Shift in time order, grouped by day, with who's on it. Admins add and remove Volunteers
 * here. Prints as a sheet for the day: a block per Shift with names, phones, and a column to tick
 * off who arrived.
 */
@Component({
  template: `
    <div class="page-header no-print">
      <p class="muted">
        Who's on each Shift. Shifts that still need people are marked. Print this page for a sheet
        to check Volunteers in on the day.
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

    <h2 class="print-only">DevFestMN {{ year }} volunteer schedule</h2>

    @if (data.shifts().length) {
      <div class="tiles no-print">
        <div class="tile">
          <span class="label">Places filled</span>
          <span class="value">{{ totals().filled }} of {{ totals().needed }}</span>
        </div>
        <div class="tile">
          <span class="label">Shifts still needing people</span>
          <span class="value">{{ totals().short }} of {{ data.shifts().length }}</span>
        </div>
        <div class="tile">
          <span class="label">Volunteers</span>
          <span class="value">{{ data.roster().length }}</span>
        </div>
      </div>
    } @else if (data.loaded()) {
      <div class="card empty">
        <h3>No shifts yet</h3>
        <p class="muted">Add Roles and their Shifts on the Shifts tab first.</p>
      </div>
    }

    @if (status()) {
      <p class="status no-print" [class.error]="failed()" [class.ok]="!failed()" role="status">
        {{ status() }}
      </p>
    }

    <datalist id="volunteer-emails">
      @for (profile of data.profiles(); track profile.$key) {
        <option [value]="profile.email">{{ profile.name }}</option>
      }
    </datalist>

    @for (day of days(); track day.day) {
      <section class="day" [attr.aria-labelledby]="'day-' + $index">
        <h3 [id]="'day-' + $index">{{ day.day }}</h3>
        @for (shift of day.shifts; track shift.$key) {
          <article class="card shift" [class.short]="data.filled(shift.$key) < shift.needed">
            <header>
              <div>
                <h4>{{ data.roleName(shift.role) }}</h4>
                <span class="time">{{ shiftTimes(shift) }}</span>
              </div>
              <span class="fill">
                {{ data.filled(shift.$key) }} of {{ shift.needed }}
                @if (data.filled(shift.$key) < shift.needed) {
                  <span class="no-print">
                    · needs {{ shift.needed - data.filled(shift.$key) }}</span
                  >
                }
              </span>
            </header>

            @if (data.volunteersOn(shift.$key); as volunteers) {
              <!-- An empty Shift still prints, with blank lines to write in walk-ups. -->
              <div class="table-wrap" [class.print-only]="!volunteers.length">
                <table class="data">
                  <thead>
                    <tr>
                      <th scope="col" class="text">Name</th>
                      <th scope="col" class="text">Phone</th>
                      <th scope="col" class="text no-print">Email</th>
                      <th scope="col" class="text">Note</th>
                      <th scope="col" class="print-only arrived">Arrived</th>
                      <th scope="col" class="no-print">
                        <span class="visually-hidden">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (volunteer of volunteers; track volunteer.$key) {
                      <tr>
                        <td class="text">{{ volunteer.name }}</td>
                        <td class="text phone">{{ volunteer.phone }}</td>
                        <td class="text no-print">{{ volunteer.email }}</td>
                        <td class="text note">{{ volunteer.note }}</td>
                        <td class="print-only arrived"><span class="box"></span></td>
                        <td class="no-print">
                          <button
                            mat-button
                            class="danger"
                            type="button"
                            (click)="remove(shift, volunteer.$key, volunteer.name)"
                            [attr.aria-label]="'Remove ' + volunteer.name + ' from this shift'"
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    }
                    @for (place of openPlaces(shift); track $index) {
                      <tr class="blank">
                        <td class="text"></td>
                        <td class="text"></td>
                        <td class="text no-print"></td>
                        <td class="text"></td>
                        <td class="print-only arrived"><span class="box"></span></td>
                        <td class="no-print"></td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              @if (!volunteers.length) {
                <p class="muted no-print">Nobody yet.</p>
              }
            }

            @if (adding()?.shift === shift.$key) {
              <form class="add no-print" (submit)="add($event, shift)" autocomplete="off">
                <div class="field-grid">
                  <mat-form-field subscriptSizing="dynamic">
                    <mat-label>Email</mat-label>
                    <input
                      matInput
                      type="email"
                      name="email"
                      list="volunteer-emails"
                      [ngModel]="adding().email"
                      (ngModelChange)="setEmail($event)"
                      required
                      spellcheck="false"
                      autocapitalize="off"
                    />
                    <mat-hint
                      >Their Google account's, so they see the Shift when they sign in.</mat-hint
                    >
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>Name</mat-label>
                    <input
                      matInput
                      name="name"
                      [(ngModel)]="adding().name"
                      required
                      maxlength="100"
                    />
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>Phone (optional)</mat-label>
                    <input
                      matInput
                      type="tel"
                      name="phone"
                      [(ngModel)]="adding().phone"
                      maxlength="40"
                    />
                  </mat-form-field>
                </div>
                @if (adding().confirming; as reasons) {
                  <div class="notice warn" role="alert">
                    @for (reason of reasons; track reason) {
                      <p>{{ reason }}</p>
                    }
                  </div>
                }
                <div class="actions">
                  <button mat-flat-button type="submit" [disabled]="!!addProblem() || busy()">
                    {{ adding().confirming ? 'Add anyway' : 'Add volunteer' }}
                  </button>
                  <button mat-button type="button" (click)="adding.set(null)">Cancel</button>
                  <span class="status error" role="status">{{ addProblem() }}</span>
                </div>
              </form>
            } @else {
              <div class="actions no-print">
                <button mat-stroked-button type="button" (click)="startAdding(shift)">
                  Add volunteer
                </button>
                @if (data.emailsOn([shift]); as emails) {
                  <app-copy-button
                    [text]="emails"
                    caption="Copy emails"
                    [label]="'Copy the emails of everyone on this shift'"
                  />
                }
              </div>
            }
          </article>
        }
      </section>
    }
  `,
  styles: `
    .page-header {
      margin-top: 0;
      align-items: center;
    }
    .day {
      padding: 0;
    }
    .day > h3 {
      margin: 8px 0 16px;
    }
    .shift header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 4px 16px;
      margin-bottom: 12px;
    }
    .shift h4 {
      display: inline;
      font: var(--mat-sys-title-medium);
      font-weight: 700;
      margin: 0 12px 0 0;
    }
    .time {
      font: var(--mat-sys-body-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .fill {
      font: var(--mat-sys-label-large);
      font-variant-numeric: tabular-nums;
    }
    .shift.short {
      border-left: 4px solid var(--mat-sys-error);
    }
    .shift.short .fill {
      color: var(--mat-sys-error);
    }
    .shift .table-wrap {
      margin-bottom: 12px;
    }
    /* Outranks the admin's table.data .text, which lets text wrap. */
    table.data td.text.phone {
      white-space: nowrap;
    }
    .blank {
      display: none;
    }
    .note {
      min-width: 16ch;
      max-width: 40ch;
    }
    .add {
      margin-top: 12px;
    }
    .add .notice p {
      margin: 0 0 4px;
    }
    .print-only {
      display: none;
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    @media print {
      .print-only {
        display: block;
      }
      th.print-only,
      td.print-only {
        display: table-cell;
      }
      .day + .day {
        break-before: page;
      }
      .shift {
        break-inside: avoid;
        border: 1px solid #000;
        border-radius: 0;
        padding: 12px;
        margin-bottom: 12px;
      }
      .shift.short {
        border-left: 1px solid #000;
      }
      tr.blank {
        display: table-row;
      }
      tr.blank td {
        height: 28px;
      }
      .shift.short .fill {
        color: inherit;
      }
      .arrived {
        width: 1%;
        text-align: center !important;
      }
      .box {
        display: inline-block;
        width: 16px;
        height: 16px;
        border: 1px solid #000;
      }
    }
  `,
  imports: [FormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, CopyButtonComponent],
})
export class VolunteerScheduleComponent {
  data = inject(VolunteerData);
  private document = inject(DOCUMENT);
  readonly year = environment.year;
  readonly shiftTimes = shiftTimes;

  days = computed(() => shiftsByDay(this.data.shifts()));

  totals = computed(() => {
    let filled = 0;
    let needed = 0;
    let short = 0;
    for (const shift of this.data.shifts()) {
      const count = this.data.filled(shift.$key);
      // Extra people on one Shift don't fill places on another.
      filled += Math.min(count, shift.needed);
      needed += shift.needed;
      if (count < shift.needed) short++;
    }
    return { filled, needed, short };
  });

  adding = signal<AddDraft | null>(null);
  busy = signal(false);
  status = signal('');
  failed = signal(false);

  print() {
    this.document.defaultView?.print();
  }

  /** One for each place still open on a Shift, for blank lines on the printout. */
  openPlaces(shift: Shift) {
    return Array.from({ length: Math.max(0, shift.needed - this.data.filled(shift.$key)) });
  }

  startAdding(shift: Shift) {
    this.status.set('');
    this.adding.set({ shift: shift.$key, email: '', name: '', phone: '' });
  }

  /** Fills in the name and phone of someone who has volunteered before. */
  setEmail(email: string) {
    const draft = { ...this.adding(), email, confirming: undefined };
    const known = EMAIL.test(email.trim())
      ? this.data.profiles().find((profile) => profile.$key === volunteerKey(email))
      : undefined;
    if (known) {
      draft.name ||= known.name;
      draft.phone ||= known.phone ?? '';
    }
    this.adding.set(draft);
  }

  addProblem() {
    const draft = this.adding();
    if (!draft) return '';
    if (!EMAIL.test(draft.email.trim())) return 'Enter their email.';
    if (!draft.name.trim()) return 'Enter their name.';
    if (this.data.signUps()[draft.shift]?.[volunteerKey(draft.email)]) {
      return "They're already on this shift.";
    }
    return '';
  }

  async add(event: Event, shift: Shift) {
    event.preventDefault();
    const draft = this.adding();
    if (!draft || this.addProblem()) return;
    if (!draft.confirming) {
      const reasons = this.reasonsToCheck(shift, volunteerKey(draft.email));
      if (reasons.length) {
        this.adding.set({ ...draft, confirming: reasons });
        return;
      }
    }
    await this.run(`Added ${draft.name.trim()}.`, () => this.data.addVolunteer(shift.$key, draft));
    if (!this.failed()) this.adding.set(null);
  }

  /** What an Admin should know before adding this person: a full Shift, or a clash. */
  private reasonsToCheck(shift: Shift, volunteer: string) {
    const reasons: string[] = [];
    const filled = this.data.filled(shift.$key);
    if (filled >= shift.needed) {
      reasons.push(`This shift already has ${filled} of the ${shift.needed} it needs.`);
    }
    for (const other of clashes(volunteer, shift, this.data.shifts(), this.data.signUps())) {
      reasons.push(
        `They're also on ${this.data.roleName(other.role)}, ${shiftTimes(other)}, at the same time.`,
      );
    }
    return reasons;
  }

  async remove(shift: Shift, volunteer: string, name: string) {
    await this.run(
      `Took ${name} off ${this.data.roleName(shift.role)}, ${shiftTimes(shift)}.`,
      () => this.data.removeVolunteer(shift.$key, volunteer),
    );
  }

  private async run(done: string, save: () => Promise<void>) {
    this.busy.set(true);
    this.failed.set(false);
    this.status.set('');
    try {
      await save();
      this.status.set(done);
    } catch (error) {
      console.error(error);
      this.failed.set(true);
      this.status.set(`Couldn't save: ${error.message ?? error}`);
    } finally {
      this.busy.set(false);
    }
  }
}
