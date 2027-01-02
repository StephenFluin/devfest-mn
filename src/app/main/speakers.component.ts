import { Component, computed, effect, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DataService, Session } from '../shared/data.service';
import { OurMeta } from '../our-meta.service';
import { environment } from '../../environments/environment';
import { ticketsOnSale } from '../shared/tickets-on-sale';
import { slugify } from '../shared/slug';
import { cfpState } from '../shared/cfp-deadline';
import { eventDateDisplay } from '../shared/event-date';

@Component({
  templateUrl: './speakers.component.html',

  imports: [RouterLink],
})
export class SpeakersComponent {
  ds = inject(DataService);

  /** The same for everyone, admins included; they manage speakers at /admin/speakers. */
  speakers = this.ds.publishedSpeakers;
  cfp = cfpState();
  slugify = slugify;
  environment = environment;
  eventDateDisplay = eventDateDisplay;
  ticketsOnSale = ticketsOnSale();

  /** Each speaker's published talks, for their tile. */
  talks = computed(() => {
    const talks = new Map<string, Session[]>();
    for (const session of this.ds.publishedSchedule()) {
      if (!session.title) continue;
      for (const key of Object.values(session.speakers ?? {})) {
        talks.set(key, [...(talks.get(key) ?? []), session]);
      }
    }
    return talks;
  });

  initials = (name = '') =>
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();

  constructor() {
    const meta = inject(OurMeta);
    // Name a few speakers so the page shows up for searches on them.
    effect(() => {
      const names = this.speakers().map((speaker) => speaker.name);
      if (!names.length) return;
      const listed =
        names.length > 3
          ? `${names.slice(0, 3).join(', ')} and more`
          : names.join(', ').replace(/, ([^,]*)$/, ' and $1');
      meta.setDescription(
        `Meet the speakers at DevFestMN ${environment.year}, ${eventDateDisplay()} in Minneapolis, including ${listed}.`,
      );
    });
  }
}
