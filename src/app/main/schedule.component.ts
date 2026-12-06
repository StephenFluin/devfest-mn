import { Component, computed, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { DataService, Session, spansSchedule } from '../shared/data.service';

import { AuthService } from '../realtime-data/auth.service';
import { AgendaService } from '../shared/agenda.service';
import { MatButtonModule } from '@angular/material/button';
import { ScheduleGridComponent } from './schedule-grid.component';
import { OurMeta } from '../our-meta.service';
import { conferenceEvent, scheduledSessionEvents } from '../shared/event-data';
import { TRACKS } from '../shared/tracks';
import { filterScheduleByTrack, type Schedule } from './schedule-filter';

@Component({
  templateUrl: './schedule.component.html',
  styleUrl: './schedule.component.css',
  imports: [ScheduleGridComponent, MatButtonModule, RouterLink],
})
export class ScheduleComponent {
  ds = inject(DataService);
  authService = inject(AuthService);
  agenda = inject(AgendaService);
  private meta = inject(OurMeta);
  router = inject(Router);

  showAgenda = signal(false);
  readonly filterOptions = [
    { name: null, label: 'All' },
    ...TRACKS.filter(({ name }) => !spansSchedule({ track: name })),
  ];
  readonly selectedTrack = signal<string | null>(null);
  private readonly scheduleResults = viewChild.required<ElementRef<HTMLElement>>('scheduleResults');
  private filterAnimation?: Animation;
  /** Admins also see unpublished sessions, so they can lay out the schedule before publishing. */
  allSessions = computed(() =>
    this.buildGrid(
      (this.authService.isAdmin() ? this.ds.schedule() : this.ds.publishedSchedule()).filter(
        (session) => session.startTime,
      ),
    ),
  );
  populatedAgenda = computed(() => this.filterToMyAgenda(this.allSessions(), this.agenda.keys()));
  readonly filtered = computed(() => {
    const track = this.selectedTrack();
    return track ? filterScheduleByTrack(this.allSessions(), track) : null;
  });
  data = computed(() =>
    this.showAgenda() ? this.populatedAgenda() : (this.filtered()?.schedule ?? this.allSessions()),
  );

  selectTrack(track: string | null) {
    if (track === this.selectedTrack()) return;

    this.selectedTrack.set(track);
    this.filterAnimation?.cancel();
    if (window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      this.filterAnimation = this.scheduleResults().nativeElement.animate(
        [
          { opacity: 0.65, transform: 'translateY(5px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 220, easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)' },
      );
    }
  }

  /**
   * For admins: every session the public schedule doesn't show. That's unpublished ones, and
   * published ones the grid has nowhere to put because they have no time or no room yet.
   */
  offSchedule = computed(() =>
    this.authService.isAdmin()
      ? this.ds.schedule().filter((session) => !session.published || !this.placed(session))
      : [],
  );

  /** Whether the grid has a cell for the session: a time, and a room unless it spans every column. */
  placed(session: Session) {
    return !!session.startTime && (spansSchedule(session) || !!session.room);
  }

  speakerNames(session: Session) {
    return Object.values(session.speakers ?? {})
      .map((key) => this.ds.speaker(key)?.name ?? 'Unknown speaker')
      .join(', ');
  }

  /** Where the session is, e.g. "10 AM, Room A", or what it's still missing. */
  slot(session: Session) {
    const when = session.startTime ? this.ds.customDateFormatter(session.startTime) : 'No time yet';
    return session.room ? `${when}, ${session.room}` : `${when}, no room yet`;
  }

  publish(session: Session) {
    this.ds
      .save('schedule', { $key: session.$key, published: true })
      .catch((err) => console.error('Error publishing session', err));
  }

  delete(session: Session) {
    if (!confirm(`Delete "${session.title || 'this session'}"? This can't be undone.`)) return;
    this.ds
      .delete('schedule', session)
      .catch((err) => console.error('Error deleting session', err));
  }

  constructor() {
    // The conference with its scheduled sessions as sub-events.
    effect(() => {
      const events = scheduledSessionEvents(
        this.ds.publishedSchedule(),
        (key) => this.ds.speaker(key),
        {
          showSchedule: this.ds.showSchedule(),
          showRegister: this.ds.showRegister(),
          travelMinutes: this.ds.travelMinutes(),
        },
      );
      this.meta.setStructuredData({
        '@context': 'https://schema.org',
        ...conferenceEvent(
          { showRegister: this.ds.showRegister() },
          events.length ? { subEvent: events } : {},
        ),
      });
    });
  }

  /**
   * Session data should look like data[time][room] = session;
   */
  buildGrid(list: Session[]): Schedule {
    const data = {};
    for (const session of list) {
      const time = session.startTime;
      if (typeof data[time] !== 'object') {
        data[time] = {};
      }

      // Get height of box
      if (!session.blocks) {
        session.blocks = 1;
      }
      if (!spansSchedule(session)) {
        data[time][session.room] = session;
      } else {
        data[time]['all'] = session;
      }
    }

    const pad = (n) => (n < 10 ? '0' + n : n);
    // Look for holes
    for (const time in data) {
      if (Object.hasOwn(data, time)) {
        const slot = data[time];
        // Holes can only exist if there isn't an "all" session
        if (!slot.all) {
          for (const room of this.ds.getVenueLayout().rooms) {
            if (!slot[room]) {
              // Found a hole in this room, checking previous time slot
              const previous =
                time.substr(0, 11) + pad(parseInt(time.substr(11, 2), 10) - 1) + time.substr(13);

              if (!data[previous]) {
                // This is fine, it just means we're probably at the beginning of a day
                continue;
              }

              // Placeholder if there's nothing in the previous time slot, or there is and it's a short one
              if (!data[previous][room]) {
                data[time][room] = 'placeholder';
              } else if (!data[previous][room].blocks || data[previous][room].blocks < 2) {
                // This room has nothing in it!
                data[time][room] = 'placeholder';
              }
            }
          }
        }
      }
    }

    const startTimes = Object.keys(data).sort();
    return {
      startTimes: startTimes,
      gridData: data,
      rooms: this.ds.getVenueLayout().rooms,
    };
  }

  /**
   * Take in a full schedule and a set of agenda keys, return a new schedule of just those sessions the user has selected.
   */
  filterToMyAgenda(allData: Schedule, myAgendaKeys: Set<string>): Schedule {
    const result: Schedule = { startTimes: allData.startTimes, gridData: {}, rooms: [] };

    const resultSessions = {};
    const allSessions = allData.gridData;
    const rooms = [];

    for (const time in allSessions) {
      if (Object.hasOwn(allSessions, time)) {
        resultSessions[time] = {};

        const slot = allSessions[time];
        if (!slot.all) {
          for (const room in slot) {
            if (Object.hasOwn(slot, room)) {
              const session = slot[room];
              if (myAgendaKeys.has(session.$key)) {
                // Track which rooms we actually need.
                if (!(room in rooms)) {
                  rooms.push(room);
                }
                resultSessions[time][room] = session;
              }
            }
          }
        } else {
          // Ignore user preferences for "all" sessions
          resultSessions[time].all = slot.all;
        }
      }
    }

    // We do this to maintain the original order of the rooms
    const returnRooms = [];
    for (const room of this.ds.getVenueLayout().rooms) {
      if (rooms.indexOf(room) !== -1) {
        returnRooms.push(room);
      }
    }
    result.gridData = resultSessions;
    result.rooms = returnRooms;
    return result;
  }

  addSession() {
    this.router.navigate(['/', 'admin', 'sessions', 'new', 'edit']);
  }
}
