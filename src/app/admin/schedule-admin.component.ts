import { CdkDrag, CdkDragDrop, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { environment } from '../../environments/environment';
import { DataService, Session, spansSchedule } from '../shared/data.service';
import { eventUtcOffset } from '../shared/event-data';
import { eventDate, eventDateDisplay } from '../shared/event-date';
import {
  BoardRow,
  boardRows,
  isPlaced,
  Move,
  planMove,
  Slot,
  slotProblems,
} from './schedule-board';

/** Rows to start with, until an admin adds or removes some. */
const DEFAULT_TIMES = ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00'];
const TIMES_KEY = `scheduleTimes${environment.year}`;

/**
 * The schedule as a board to arrange: drag available sessions into a time and room, between slots,
 * or back off. Every drop saves right away and can be undone. Each card also has a Move button, for
 * keyboards and for phones, where dragging is fiddly.
 */
@Component({
  selector: 'app-schedule-admin',
  host: { '(document:keydown.escape)': 'picked.set(undefined)' },
  template: `
    <div class="page-header">
      <div>
        <h2>Schedule</h2>
        <p class="muted">
          Drag sessions into place for {{ eventDateDisplay() }}. Changes save right away.
          @if (ds.showSchedule()) {
            <strong>The schedule is announced</strong>, so moving a published session changes it for
            everyone.
          } @else {
            The schedule isn't announced yet; that's on
            <a routerLink="/admin/settings">Site settings</a>.
          }
        </p>
      </div>
      <a mat-flat-button routerLink="/admin/sessions/new/edit" [state]="returnTo">New session</a>
    </div>

    <div class="messages" role="status">
      @if (error(); as error) {
        <p class="notice warn">{{ error }}</p>
      }
      @if (picked(); as session) {
        <p class="notice">
          <span>Moving “{{ session.title || 'Untitled' }}”. Choose where it goes.</span>
          <button mat-button type="button" (click)="picked.set(undefined)">Cancel</button>
        </p>
      } @else if (last(); as last) {
        <p class="notice">
          <span>{{ last.text }}</span>
          <button mat-button type="button" [disabled]="saving()" (click)="undo()">Undo</button>
        </p>
      }
    </div>

    <div class="layout" cdkDropListGroup [class.picking]="picked()">
      <div class="board">
        <div class="table-wrap" cdkScrollable>
          <table>
            <thead>
              <tr>
                <th scope="col"><span class="visually-hidden">Time</span></th>
                @for (room of rooms(); track room) {
                  <th scope="col">{{ room }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track row.time) {
                <tr>
                  <th scope="row">
                    {{ label(row.time) }}
                    @if (isEmpty(row)) {
                      <button
                        type="button"
                        class="remove"
                        [attr.aria-label]="'Remove the ' + label(row.time) + ' row'"
                        title="Remove this row"
                        (click)="removeTime(row.time)"
                      >
                        ×
                      </button>
                    }
                  </th>
                  @if (row.spanning.length) {
                    <td
                      class="slot wide"
                      [attr.colspan]="rooms().length"
                      cdkDropList
                      cdkDropListSortingDisabled
                      [cdkDropListData]="slotAt(row.time)"
                      [cdkDropListEnterPredicate]="forEveryone"
                      (cdkDropListDropped)="drop($event)"
                    >
                      @for (session of everyoneAt(row); track session.$key) {
                        <div
                          class="session-card track-{{ session.track }}"
                          cdkDrag
                          [cdkDragData]="session"
                          [cdkDragStartDelay]="dragDelay"
                          [cdkDragDisabled]="saving() || !!picked()"
                          [class.draft]="!session.published"
                          [class.picked]="picked()?.$key === session.$key"
                        >
                          <ng-container *ngTemplateOutlet="card; context: { $implicit: session }" />
                        </div>
                      }
                      @if (picked(); as session) {
                        @if (forEveryoneSession(session) && !row.spanning.includes(session)) {
                          <button
                            type="button"
                            class="place"
                            (click)="place(session, slotAt(row.time))"
                          >
                            Put it at {{ label(row.time) }}
                          </button>
                        }
                      }
                    </td>
                  } @else {
                    @for (cell of row.cells; track cell.room) {
                      <td
                        class="slot"
                        cdkDropList
                        cdkDropListSortingDisabled
                        [cdkDropListData]="slotAt(row.time, cell.room)"
                        (cdkDropListDropped)="drop($event)"
                      >
                        @for (session of cell.sessions; track session.$key) {
                          <div
                            class="session-card track-{{ session.track }}"
                            cdkDrag
                            [cdkDragData]="session"
                            [cdkDragStartDelay]="dragDelay"
                            [cdkDragDisabled]="saving() || !!picked()"
                            [class.draft]="!session.published"
                            [class.picked]="picked()?.$key === session.$key"
                          >
                            <ng-container
                              *ngTemplateOutlet="card; context: { $implicit: session }"
                            />
                          </div>
                        }
                        @if (cell.continuing; as session) {
                          <p class="continuing">↑ {{ session.title || 'Untitled' }} continues</p>
                        }
                        @if (picked(); as session) {
                          @if (!cell.sessions.includes(session)) {
                            <button
                              type="button"
                              class="place"
                              (click)="place(session, slotAt(row.time, cell.room))"
                              [attr.aria-label]="
                                (cell.sessions.length === 1 && !forEveryoneSession(session)
                                  ? 'Swap at '
                                  : 'Put it at ') +
                                label(row.time) +
                                ' in ' +
                                cell.room
                              "
                            >
                              {{
                                cell.sessions.length === 1 && !forEveryoneSession(session)
                                  ? 'Swap'
                                  : 'Put it here'
                              }}
                            </button>
                          }
                        } @else if (!cell.sessions.length && !cell.continuing) {
                          <a
                            class="add"
                            [routerLink]="[
                              '/admin/sessions/new/edit',
                              startTimeAt(row.time),
                              cell.room,
                            ]"
                            [state]="returnTo"
                            [attr.aria-label]="
                              'New session at ' + label(row.time) + ' in ' + cell.room
                            "
                            >+ New</a
                          >
                        }
                      </td>
                    }
                  }
                </tr>
              } @empty {
                <tr>
                  <td [attr.colspan]="rooms().length + 1" class="muted">Add a time to start.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <form class="add-time" (submit)="addTime($event, time)">
          <label for="new-time">Add a start time</label>
          <input #time id="new-time" type="time" step="300" required />
          <button mat-stroked-button type="submit">Add row</button>
          <a mat-button routerLink="/admin/rooms">Manage rooms</a>
        </form>
      </div>

      <section class="available" aria-labelledby="available-heading">
        <h3 id="available-heading">
          Available sessions <span class="count">{{ available().length }}</span>
        </h3>
        @if (available().length > 5 || search()) {
          <label>
            <span class="visually-hidden">Search available sessions</span>
            <input
              type="search"
              placeholder="Search title, speaker or track"
              [value]="search()"
              (input)="search.set($any($event.target).value)"
            />
          </label>
        }
        @if (picked(); as session) {
          @if (placed(session)) {
            <button type="button" class="place" (click)="place(session, null)">
              Take it off the schedule
            </button>
          }
        }
        <div
          class="list"
          cdkScrollable
          cdkDropList
          cdkDropListSortingDisabled
          [cdkDropListData]="null"
          (cdkDropListDropped)="drop($event)"
        >
          @for (session of matching(); track session.$key) {
            <div
              class="session-card track-{{ session.track }}"
              cdkDrag
              [cdkDragData]="session"
              [cdkDragStartDelay]="dragDelay"
              [cdkDragDisabled]="saving() || !!picked()"
              [class.draft]="!session.published"
              [class.picked]="picked()?.$key === session.$key"
            >
              <ng-container *ngTemplateOutlet="card; context: { $implicit: session }" />
            </div>
          } @empty {
            <p class="muted">
              {{
                search()
                  ? 'No available sessions match.'
                  : 'Every session has a slot. Drag one here to take it off the schedule.'
              }}
            </p>
          }
        </div>
      </section>
    </div>

    <!-- What a card says. Dragging goes on the element around it, which has to be written inside its drop list to belong to it. -->
    <ng-template #card let-session>
      <a
        class="title"
        draggable="false"
        [routerLink]="['/admin/sessions', session.$key, 'edit']"
        [state]="returnTo"
        >{{ session.title || 'Untitled' }}</a
      >
      @if (speakerNames(session); as names) {
        <span class="names">{{ names }}</span>
      }
      @for (problem of problems().get(session.$key); track problem) {
        <span class="problem">⚠ {{ problem }}</span>
      }
      <span class="meta">
        @if (!session.published) {
          <span class="badge">Draft</span>
        }
        {{ session.track === 'all' ? 'For everyone' : session.track || 'No track' }}
        @if (session.blocks > 1) {
          · {{ session.blocks }} hours
        }
        <button
          type="button"
          class="move"
          [disabled]="saving()"
          [attr.aria-label]="'Move ' + (session.title || 'untitled session')"
          [attr.aria-pressed]="picked()?.$key === session.$key"
          (click)="pick(session)"
        >
          Move
        </button>
      </span>
    </ng-template>
  `,
  styleUrl: './schedule-admin.component.css',
  imports: [
    CdkDrag,
    CdkDropList,
    CdkDropListGroup,
    CdkScrollable,
    MatButtonModule,
    NgTemplateOutlet,
    RouterLink,
  ],
})
export class ScheduleAdminComponent {
  ds = inject(DataService);
  eventDateDisplay = eventDateDisplay;
  readonly returnTo = { returnTo: '/admin/schedule' };
  /** On touch screens, hold to drag, so swiping still scrolls. */
  readonly dragDelay = { touch: 250, mouse: 0 };

  /** Start times with a row whether or not anything's in them, remembered in this browser. */
  private extraTimes = signal<string[]>(savedTimes());
  search = signal('');
  /** The session being moved with its Move button. */
  picked = signal<Session | undefined>(undefined);
  saving = signal(false);
  error = signal('');
  /** The last change, and how to put it back. */
  last = signal<{ text: string; back: Move[] } | undefined>(undefined);

  rooms = computed(() => this.ds.scheduleRooms(this.ds.schedule()));
  rows = computed(() => boardRows(this.ds.schedule(), this.rooms(), this.extraTimes()));
  available = computed(() =>
    this.ds
      .schedule()
      .filter((session) => !isPlaced(session))
      .sort((a, b) => (a.title ?? '').localeCompare(b.title ?? '')),
  );
  matching = computed(() => {
    const terms = this.search().toLowerCase().split(/\s+/).filter(Boolean);
    return this.available().filter((session) => {
      const text = [session.title, session.track, this.speakerNames(session)]
        .join('\n')
        .toLowerCase();
      return terms.every((term) => text.includes(term));
    });
  });
  problems = computed(() => {
    const sessions = this.ds.schedule();
    const nameOf = (key: string) => this.ds.speaker(key)?.name;
    return new Map(
      sessions.map((item) => [item.$key, slotProblems(item, sessions, nameOf, eventDate())]),
    );
  });

  placed = isPlaced;
  forEveryoneSession = spansSchedule;
  /** A row taken by a session for everyone only has space for another one. */
  forEveryone = (drag: CdkDrag<Session>) => spansSchedule(drag.data);
  slotAt = (time: string, room?: string): Slot => ({ time, room });
  startTimeAt = (time: string) => `${eventDate()}T${time}${eventUtcOffset()}`;
  label = (time: string) => this.ds.customDateFormatter(this.startTimeAt(time));
  /** Everything in a row a session for everyone takes, with any talks it hides. */
  everyoneAt = (row: BoardRow) => [...row.spanning, ...row.cells.flatMap((cell) => cell.sessions)];
  isEmpty = (row: BoardRow) =>
    !row.spanning.length && row.cells.every((cell) => !cell.sessions.length);

  speakerNames(session: Session) {
    return Object.values(session.speakers ?? {})
      .map((key) => this.ds.speaker(key)?.name ?? 'Unknown speaker')
      .join(', ');
  }

  addTime(event: Event, input: HTMLInputElement) {
    event.preventDefault();
    if (!input.value) return;
    this.saveTimes([...new Set([...this.extraTimes(), input.value])].sort());
    input.value = '';
  }

  removeTime(time: string) {
    this.saveTimes(this.extraTimes().filter((other) => other !== time));
  }

  private saveTimes(times: string[]) {
    this.extraTimes.set(times);
    try {
      localStorage.setItem(TIMES_KEY, JSON.stringify(times));
    } catch {
      // Storage can be full or turned off; the rows still last until the page is closed.
    }
  }

  pick(session: Session) {
    this.picked.update((current) => (current?.$key === session.$key ? undefined : session));
  }

  drop(event: CdkDragDrop<Slot | null, unknown, Session>) {
    if (event.container === event.previousContainer || !event.isPointerOverContainer) return;
    this.place(event.item.data, event.container.data);
  }

  async place(dragged: Session, to: Slot | null) {
    this.picked.set(undefined);
    if (this.saving()) return;
    const sessions = this.ds.schedule();
    const find = (key: string) => sessions.find((other) => other.$key === key);
    // As it is now: someone else may have changed it since it was picked up.
    const session = find(dragged.$key);
    if (!session) {
      this.error.set('That session was deleted.');
      return;
    }
    const moves = planMove(session, to, sessions, this.startTimeAt);
    if (!moves.length) return;
    const back = moves.map(({ key }) => ({
      key,
      startTime: find(key).startTime ?? null,
      room: find(key).room ?? null,
    }));
    const where = (move: Move) =>
      !move.startTime
        ? 'off the schedule'
        : `to ${this.ds.customDateFormatter(move.startTime)}${move.room ? `, ${move.room}` : ''}`;
    const text = moves
      .map((move) => `Moved “${find(move.key).title || 'Untitled'}” ${where(move)}.`)
      .join(' ');
    // Keep the rows it left and joined, so they don't vanish when they empty out.
    const times = back.map((move) => move.startTime?.slice(11, 16)).filter(Boolean);
    this.saveTimes([...new Set([...this.extraTimes(), ...times])].sort());
    if (await this.save(moves)) this.last.set({ text, back });
  }

  async undo() {
    const last = this.last();
    if (last && (await this.save(last.back))) this.last.set(undefined);
  }

  private async save(moves: Move[]) {
    this.saving.set(true);
    this.error.set('');
    try {
      await this.ds.moveSessions(moves);
      return true;
    } catch (error) {
      console.error('Error moving sessions', error);
      this.error.set(`Couldn't save the move: ${error.message ?? error}`);
      return false;
    } finally {
      this.saving.set(false);
    }
  }
}

function savedTimes(): string[] {
  try {
    const times = JSON.parse(localStorage.getItem(TIMES_KEY));
    if (Array.isArray(times)) return times.filter((time) => /^\d\d:\d\d$/.test(time));
  } catch {
    // Nothing saved, nowhere to save it, or on the server.
  }
  return DEFAULT_TIMES;
}
