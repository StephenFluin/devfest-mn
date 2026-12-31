import { Component, computed, effect, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { storedHtml } from '../shared/markdown';

import { environment } from '../../environments/environment';
import { ticketsOnSale } from '../shared/tickets-on-sale';
import { ADirective } from '../a.directive';
import { OurMeta } from '../our-meta.service';
import { AuthService } from '../realtime-data/auth.service';
import { DataService, Session, Speaker } from '../shared/data.service';
import { slugify, summarize } from '../shared/slug';
import { speakerLinks } from '../shared/speaker-links';
import { conferenceEvent, sessionEvent } from '../shared/event-data';
import { speakerMarkdownUrl } from '../shared/llms';
import { eventDateDisplay } from '../shared/event-date';

/** An absolute URL for an image that may be stored as a site-relative path. */
const absolute = (url: string) => (url.startsWith('/') ? `${environment.siteUrl}${url}` : url);

@Component({
  selector: 'app-speaker-full',
  templateUrl: 'speaker-full.component.html',
  imports: [RouterLink, ADirective],
})
export class SpeakerFullComponent {
  auth = inject(AuthService);
  private ds = inject(DataService);
  environment = environment;
  eventDateDisplay = eventDateDisplay;
  ticketsOnSale = ticketsOnSale();
  slugify = slugify;
  summarize = summarize;

  readonly speaker = input<Speaker>(undefined);
  readonly year = input(undefined);

  renderedBio = computed(() => storedHtml(this.speaker()?.renderedBio, this.speaker()?.bio));
  sessions = computed(() => this.ds.sessionsFor(this.speaker()?.$key));
  /** The talks listed on the page: admins also see unpublished ones. Meta tags use `sessions`. */
  talks = computed(() =>
    this.ds.sessionsFor(this.speaker()?.$key, { unpublished: this.auth.isAdmin() }),
  );
  /** Only the links the speaker has supplied. */
  links = computed(() => speakerLinks(this.speaker()));

  constructor() {
    const meta = inject(OurMeta);
    effect(() => {
      const speaker = this.speaker();
      if (!speaker?.name) return;
      const path = `speakers/${speaker.$key}/${slugify(speaker.name)}`;
      const sessions = this.sessions();
      meta.setPageTitle(`${speaker.name} – Speaking at DevFestMN ${environment.year}`);
      meta.setCanonical(path);
      // Only published speakers have a Markdown copy; an admin previewing one gets no link.
      meta.setMarkdown(speaker.published ? speakerMarkdownUrl(speaker) : null);
      meta.setDescription(describe(speaker, sessions));
      meta.setType('profile');
      const alt = `${speaker.name}, speaker at DevFestMN ${environment.year}`;
      if (speaker.published) {
        // Rendered by the server (src/speaker-card.ts). The version changes whenever the
        // speaker or one of their sessions is saved, so shares pick up the new card.
        const version = Math.max(
          speaker.updatedAt ?? 0,
          ...sessions.map((session) => session.updatedAt ?? 0),
        );
        meta.setImage(`${environment.siteUrl}/og/speakers/${speaker.$key}.png?v=${version}`, alt, {
          width: 1200,
          height: 630,
        });
      } else if (speaker.imageUrl) {
        meta.setImage(absolute(speaker.imageUrl), alt);
      }
      const events = sessions
        .map((session) =>
          sessionEvent(session, this.ds.publishedSchedule(), (key) => this.ds.speaker(key), {
            showSchedule: this.ds.showSchedule(),
            showRegister: this.ds.showRegister(),
            travelMinutes: this.ds.travelMinutes(),
            standalone: true,
          }),
        )
        .filter(Boolean);
      meta.setStructuredData(
        personData(
          speaker,
          path,
          this.links().map((link) => link.url),
          events,
          this.ds.showRegister(),
        ),
      );
    });
  }
}

/** Leads with the session, since that's what people search for, then the bio. */
function describe(speaker: Speaker, sessions: Session[]) {
  const titles = sessions.map((session) => session.title).filter(Boolean);
  const who = speaker.company ? `${speaker.name} from ${speaker.company}` : speaker.name;
  const about = titles.length ? ` on “${titles.join('” and “')}”` : '';
  const intro = `${who} speaks${about} at DevFestMN ${environment.year}, ${eventDateDisplay()} in Minneapolis.`;
  // Add the bio only when it fits; a bio cut to a few words reads worse than none.
  const full = speaker.bio ? `${intro} ${summarize(speaker.bio, 1000)}` : intro;
  return full.length <= 160 ? full : summarize(intro);
}

/** The speaker, performing in their scheduled sessions (or the conference, before sessions have times). */
function personData(
  speaker: Speaker,
  path: string,
  sameAs: string[],
  sessions: object[],
  showRegister: boolean,
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: speaker.name,
    url: `${environment.siteUrl}/${path}`,
    ...(speaker.imageUrl && { image: absolute(speaker.imageUrl) }),
    ...(speaker.bio && { description: summarize(speaker.bio) }),
    ...(speaker.company && { worksFor: { '@type': 'Organization', name: speaker.company } }),
    ...(sameAs.length && { sameAs }),
    performerIn: sessions.length ? sessions : conferenceEvent({ showRegister }),
  };
}
