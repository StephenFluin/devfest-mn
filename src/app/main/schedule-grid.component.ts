import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  input,
} from '@angular/core';
import { DataService } from '../shared/data.service';
import { AuthService } from '../realtime-data/auth.service';
import { GetSpeakerPipe } from '../shared/get-speaker.pipe';
import { slugify } from '../shared/slug';
import { currentSlot } from '../shared/current-slot';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { JsonPipe, KeyValuePipe, NgTemplateOutlet } from '@angular/common';
import { TRACKS } from '../shared/tracks';
import { AgendaService } from '../shared/agenda.service';

@Component({
  selector: 'app-schedule-grid',
  templateUrl: 'schedule-grid.component.html',
  imports: [RouterLink, MatButtonModule, JsonPipe, KeyValuePipe, GetSpeakerPipe, NgTemplateOutlet],
})
export class ScheduleGridComponent {
  slugify = slugify;
  ds = inject(DataService);
  auth = inject(AuthService);
  private agenda = inject(AgendaService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private document = inject(DOCUMENT);

  readonly data = input(undefined);
  readonly forceMobile = input<boolean>(undefined);
  /** A track to pick out: the other talks stay in place, faded, so you can see where it sits in the day. */
  readonly highlight = input<string | null>(null);

  /**
   * What the colors mean: the tracks of the sessions shown, in the usual order, plus "Other" for
   * sessions whose track has no color of its own.
   */
  legend = computed(() => {
    const used = new Set<string>();
    for (const slot of Object.values(this.data()?.gridData ?? {})) {
      for (const session of Object.values(slot as object)) {
        if (session?.title) used.add(session.track ?? '');
      }
    }
    const known = TRACKS.filter((track) => used.has(track.name));
    const other = [...used].some((name) => !TRACKS.some((track) => track.name === name));
    return other ? [...known, { name: '', label: 'Other' }] : known;
  });

  /** Whether a talk in a room is faded back because it isn't in the highlighted track. */
  dimmed(session: { track?: string }) {
    const track = this.highlight();
    return !!track && session.track !== track;
  }

  /** Whether to star a talk as saved. Not in My Agenda itself, where every talk is saved. */
  inAgenda(session: { $key?: string }) {
    return !this.forceMobile() && this.agenda.has(session.$key);
  }

  constructor() {
    // On the event day, open the schedule at the sessions happening now, once they've loaded...
    let scrolledOnLoad = false;
    afterRenderEffect(() => {
      if (scrolledOnLoad || !this.data()?.startTimes?.length) return;
      scrolledOnLoad = true;
      this.scrollToNow('instant');
    });

    // ...and again whenever someone comes back to the tab, since phones often reopen it at the top.
    const onVisible = () => {
      if (this.document.visibilityState === 'visible') this.scrollToNow('smooth');
    };
    afterNextRender(() => this.document.addEventListener('visibilitychange', onVisible));
    inject(DestroyRef).onDestroy(() =>
      this.document.removeEventListener('visibilitychange', onVisible),
    );
  }

  /**
   * Scrolls to the time slot happening now, in the phone-sized list only: the desktop grid fits the
   * whole day on screen.
   */
  private scrollToNow(behavior: ScrollBehavior) {
    const time = currentSlot(this.data()?.startTimes ?? []);
    if (!time) return;
    const slot = Array.from(
      this.host.nativeElement.querySelectorAll<HTMLElement>('.schedule.small [data-time]'),
    ).find((element) => element.dataset['time'] === time);
    // Not rendered when the list is hidden, as it is on wide screens.
    if (!slot?.getClientRects().length) return;
    slot.scrollIntoView({ behavior, block: 'start' });
  }
}
