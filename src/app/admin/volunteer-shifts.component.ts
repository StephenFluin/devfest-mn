import { Component, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TextFieldModule } from '@angular/cdk/text-field';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import { environment } from '../../environments/environment';
import {
  dayLabel,
  MAX_NEEDED,
  Shift,
  shiftTime,
  shiftTimes,
  splitShiftTime,
  VolunteerRole,
} from '../shared/volunteering';
import { CopyButtonComponent } from './copy-button.component';
import { VolunteerData } from './volunteer-data.service';

interface RoleDraft {
  key?: string;
  name: string;
  description: string;
}

interface ShiftDraft {
  role: string;
  /** The Shift being edited, as saved; absent for a new one. */
  original?: Shift;
  date: string;
  start: string;
  end: string;
  needed: number;
}

/** Things that would be deleted, waiting for the Admin to confirm. */
interface Deleting {
  kind: 'role' | 'shift';
  key: string;
}

/**
 * Roles the event needs Volunteers for, and each Role's Shifts: when they are and how many
 * Volunteers they need. Changing a Shift never takes anyone off it; deleting one asks first.
 */
@Component({
  template: `
    <div class="page-header">
      <p class="muted">
        A Role is a kind of help, like Check-in. Each Role has Shifts: a time and how many
        Volunteers it needs. Times are Minneapolis time.
      </p>
      <button mat-flat-button type="button" (click)="newRole()">Add role</button>
    </div>

    @if (status()) {
      <p class="status" [class.error]="failed()" [class.ok]="!failed()" role="status">
        {{ status() }}
      </p>
    }

    @if (roleDraft(); as draft) {
      @if (!draft.key) {
        <ng-container *ngTemplateOutlet="roleForm; context: { $implicit: draft }" />
      }
    }

    @if (data.loaded() && !data.roles().length && !roleDraft()) {
      <div class="card empty">
        <h3>No roles yet</h3>
        <p class="muted">Add the first Role, such as Check-in or Clean-up, then give it Shifts.</p>
      </div>
    }

    @for (role of data.roles(); track role.$key) {
      <section class="card role" [attr.aria-labelledby]="'role-' + role.$key">
        @if (roleDraft()?.key === role.$key) {
          <ng-container *ngTemplateOutlet="roleForm; context: { $implicit: roleDraft() }" />
        } @else {
          <div class="role-header">
            <div>
              <h3 [id]="'role-' + role.$key">{{ role.name }}</h3>
              @if (role.description) {
                <p class="muted description">{{ role.description }}</p>
              }
            </div>
            <div class="actions">
              @if (data.emailsOn(data.shiftsOf(role.$key)); as emails) {
                <app-copy-button
                  [text]="emails"
                  caption="Copy emails"
                  [label]="'Copy the emails of everyone on ' + role.name"
                />
              }
              <button mat-button type="button" (click)="editRole(role)">Edit</button>
              <button
                mat-button
                class="danger"
                type="button"
                (click)="deleting.set({ kind: 'role', key: role.$key })"
              >
                Delete
              </button>
            </div>
          </div>
        }

        @if (isDeleting('role', role.$key)) {
          <div class="notice warn" role="alert">
            <p>
              Delete <strong>{{ role.name }}</strong
              >, its {{ plural(data.shiftsOf(role.$key).length, 'shift') }}, and
              {{ plural(roleFilled(role.$key), 'sign-up') }}?
              @if (roleFilled(role.$key)) {
                Copy their emails first if you need to tell them.
              }
            </p>
            <div class="actions">
              <button mat-flat-button type="button" (click)="deleteRole(role.$key)">
                Delete role
              </button>
              <button mat-button type="button" (click)="deleting.set(null)">Cancel</button>
            </div>
          </div>
        }

        @if (data.shiftsOf(role.$key).length) {
          <div class="table-wrap">
            <table class="data">
              <thead>
                <tr>
                  <th scope="col" class="text">Day</th>
                  <th scope="col" class="text">Time</th>
                  <th scope="col">Filled</th>
                  <th scope="col"><span class="visually-hidden">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (shift of data.shiftsOf(role.$key); track shift.$key) {
                  <tr>
                    <td class="text">{{ dayLabel(shift.start) }}</td>
                    <td class="text">{{ shiftTimes(shift) }}</td>
                    <td [class.short]="data.filled(shift.$key) < shift.needed">
                      {{ data.filled(shift.$key) }} of {{ shift.needed }}
                    </td>
                    <td class="row-actions">
                      <button mat-button type="button" (click)="editShift(shift)">Edit</button>
                      <button
                        mat-button
                        class="danger"
                        type="button"
                        (click)="deleteShiftOrAsk(shift)"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                  @if (isDeleting('shift', shift.$key)) {
                    <tr>
                      <td colspan="4" class="text">
                        <div class="notice warn" role="alert">
                          <p>
                            Delete this shift and take
                            {{ plural(data.filled(shift.$key), 'volunteer') }} off it?
                          </p>
                          <div class="actions">
                            <button mat-flat-button type="button" (click)="deleteShift(shift.$key)">
                              Delete shift
                            </button>
                            <button mat-button type="button" (click)="deleting.set(null)">
                              Cancel
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  }
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="muted">No shifts yet.</p>
        }

        @if (shiftDraft()?.role === role.$key) {
          <form class="shift-form" (submit)="saveShift($event)" autocomplete="off">
            <h4>{{ shiftDraft().original ? 'Edit shift' : 'New shift' }}</h4>
            <div class="field-grid">
              <mat-form-field>
                <mat-label>Date</mat-label>
                <input matInput type="date" name="date" [(ngModel)]="shiftDraft().date" required />
              </mat-form-field>
              <mat-form-field>
                <mat-label>Starts</mat-label>
                <input
                  matInput
                  type="time"
                  name="start"
                  [(ngModel)]="shiftDraft().start"
                  required
                />
              </mat-form-field>
              <mat-form-field>
                <mat-label>Ends</mat-label>
                <input matInput type="time" name="end" [(ngModel)]="shiftDraft().end" required />
              </mat-form-field>
              <mat-form-field>
                <mat-label>Volunteers needed</mat-label>
                <input
                  matInput
                  type="number"
                  name="needed"
                  min="1"
                  [max]="maxNeeded"
                  step="1"
                  [(ngModel)]="shiftDraft().needed"
                  required
                />
              </mat-form-field>
            </div>
            @for (warning of shiftWarnings(); track warning) {
              <p class="notice">{{ warning }}</p>
            }
            <div class="actions">
              <button mat-flat-button type="submit" [disabled]="!!shiftProblem() || busy()">
                Save shift
              </button>
              <button mat-button type="button" (click)="shiftDraft.set(null)">Cancel</button>
              <span class="status error" role="status">{{ shiftProblem() }}</span>
            </div>
          </form>
        } @else {
          <div class="actions add-shift">
            <button mat-stroked-button type="button" (click)="newShift(role.$key)">
              Add shift
            </button>
          </div>
        }
      </section>
    }

    <ng-template #roleForm let-draft>
      <form class="card role-form" (submit)="saveRole($event, draft)" autocomplete="off">
        <h3>{{ draft.key ? 'Edit role' : 'New role' }}</h3>
        <div class="field-grid">
          <mat-form-field>
            <mat-label>Name</mat-label>
            <input
              matInput
              name="name"
              [(ngModel)]="draft.name"
              required
              maxlength="80"
              placeholder="e.g. Check-in"
            />
          </mat-form-field>
          <mat-form-field class="span-all">
            <mat-label>Description</mat-label>
            <textarea
              matInput
              name="description"
              [(ngModel)]="draft.description"
              maxlength="1000"
              cdkTextareaAutosize
              cdkAutosizeMinRows="2"
              placeholder="e.g. Greet attendees, find their tickets, and hand out badges."
            ></textarea>
            <mat-hint>Volunteers read this when they pick a Shift.</mat-hint>
          </mat-form-field>
        </div>
        <div class="actions">
          <button mat-flat-button type="submit" [disabled]="!draft.name.trim() || busy()">
            Save role
          </button>
          <button mat-button type="button" (click)="roleDraft.set(null)">Cancel</button>
        </div>
      </form>
    </ng-template>
  `,
  styles: `
    .page-header {
      margin-top: 0;
      align-items: center;
    }
    .role-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 8px 16px;
      margin-bottom: 12px;
    }
    .description {
      white-space: pre-line;
      max-width: 70ch;
    }
    .role > .card {
      margin: 0 0 16px;
      padding: 0;
      border: 0;
      background: none;
    }
    td.short {
      color: var(--mat-sys-error);
      font-weight: 600;
    }
    .row-actions {
      width: 1%;
    }
    .notice p {
      margin-bottom: 8px;
    }
    .shift-form {
      margin-top: 16px;
      padding-top: 16px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .shift-form h4 {
      font: var(--mat-sys-title-medium);
      margin: 0 0 12px;
    }
    .shift-form .notice {
      margin-bottom: 12px;
    }
    .add-shift {
      margin-top: 16px;
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  `,
  imports: [
    FormsModule,
    NgTemplateOutlet,
    TextFieldModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    CopyButtonComponent,
  ],
})
export class VolunteerShiftsComponent {
  data = inject(VolunteerData);
  readonly maxNeeded = MAX_NEEDED;
  readonly dayLabel = dayLabel;
  readonly shiftTimes = shiftTimes;

  roleDraft = signal<RoleDraft | null>(null);
  shiftDraft = signal<ShiftDraft | null>(null);
  deleting = signal<Deleting | null>(null);
  busy = signal(false);
  status = signal('');
  failed = signal(false);

  plural(count: number, noun: string) {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
  }

  isDeleting(kind: Deleting['kind'], key: string) {
    const deleting = this.deleting();
    return deleting?.kind === kind && deleting.key === key;
  }

  /** Sign-ups across all of a Role's Shifts. */
  roleFilled(role: string) {
    return this.data.shiftsOf(role).reduce((sum, shift) => sum + this.data.filled(shift.$key), 0);
  }

  newRole() {
    this.status.set('');
    this.roleDraft.set({ name: '', description: '' });
  }

  editRole(role: VolunteerRole) {
    this.status.set('');
    this.roleDraft.set({ key: role.$key, name: role.name, description: role.description ?? '' });
  }

  async saveRole(event: Event, draft: RoleDraft) {
    event.preventDefault();
    if (!draft.name.trim()) return;
    await this.run('Role saved.', () =>
      this.data.saveRole({ $key: draft.key, name: draft.name, description: draft.description }),
    );
    if (!this.failed()) this.roleDraft.set(null);
  }

  async deleteRole(key: string) {
    await this.run('Role deleted.', () => this.data.deleteRole(key));
    this.deleting.set(null);
  }

  newShift(role: string) {
    this.status.set('');
    // Start from the Role's last Shift, so a run of back-to-back Shifts is quick to add.
    const last = this.data.shiftsOf(role).at(-1);
    this.shiftDraft.set(
      last
        ? {
            role,
            date: splitShiftTime(last.end).date,
            start: splitShiftTime(last.end).time,
            end: '',
            needed: last.needed,
          }
        : { role, date: environment.eventDate, start: '', end: '', needed: 1 },
    );
  }

  editShift(shift: Shift) {
    this.status.set('');
    const start = splitShiftTime(shift.start);
    this.shiftDraft.set({
      role: shift.role,
      original: shift,
      date: start.date,
      start: start.time,
      end: splitShiftTime(shift.end).time,
      needed: shift.needed,
    });
  }

  /** Why the Shift being edited can't be saved, if it can't. */
  shiftProblem() {
    const draft = this.shiftDraft();
    if (!draft) return '';
    if (!draft.date || !draft.start || !draft.end) return 'Choose a date, start and end.';
    if (draft.end <= draft.start) return 'The shift has to end after it starts.';
    const needed = Number(draft.needed);
    if (!Number.isInteger(needed) || needed < 1 || needed > MAX_NEEDED) {
      return `Volunteers needed is a whole number from 1 to ${MAX_NEEDED}.`;
    }
    return '';
  }

  /** What saving changes for the Volunteers already on the Shift being edited. */
  shiftWarnings() {
    const draft = this.shiftDraft();
    if (!draft?.original || this.shiftProblem()) return [];
    const filled = this.data.filled(draft.original.$key);
    if (!filled) return [];
    const warnings = [];
    const start = shiftTime(draft.date, draft.start);
    const end = shiftTime(draft.date, draft.end);
    if (start !== draft.original.start || end !== draft.original.end) {
      warnings.push(
        `${this.plural(filled, 'volunteer')} signed up for the old time. They stay on the shift; copy the Role's emails to tell them it moved.`,
      );
    }
    if (Number(draft.needed) < filled) {
      warnings.push(
        `This shift already has ${this.plural(filled, 'volunteer')}, more than it will need. Nobody is taken off.`,
      );
    }
    return warnings;
  }

  async saveShift(event: Event) {
    event.preventDefault();
    const draft = this.shiftDraft();
    if (!draft || this.shiftProblem()) return;
    await this.run('Shift saved.', () =>
      this.data.saveShift({
        $key: draft.original?.$key,
        role: draft.role,
        start: shiftTime(draft.date, draft.start),
        end: shiftTime(draft.date, draft.end),
        needed: Number(draft.needed),
      }),
    );
    if (!this.failed()) this.shiftDraft.set(null);
  }

  /** Deletes an empty Shift straight away; asks first when people are on it. */
  deleteShiftOrAsk(shift: Shift) {
    if (this.data.filled(shift.$key)) {
      this.deleting.set({ kind: 'shift', key: shift.$key });
    } else {
      void this.deleteShift(shift.$key);
    }
  }

  async deleteShift(key: string) {
    await this.run('Shift deleted.', () => this.data.deleteShift(key));
    this.deleting.set(null);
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
