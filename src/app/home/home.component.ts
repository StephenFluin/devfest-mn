import { Component, computed, DOCUMENT, effect, inject, PLATFORM_ID } from '@angular/core';
import { DatePipe, isPlatformServer } from '@angular/common';

import { environment } from '../../environments/environment';
import { RouterLink } from '@angular/router';

import { ADirective } from '../a.directive';

import { TicketEmbedComponent } from '../ticket-embed/ticket-embed.component';
import { TicketCheckoutComponent } from '../tickets/ticket-checkout.component';
import { noteTicketClick } from '../tickets/checkout-origin';
import { OurMeta } from '../our-meta.service';
import { cfpCountdown, cfpState } from '../shared/cfp-deadline';
import { dayOf } from '../shared/day-of';
import { ticketsOnSale } from '../shared/tickets-on-sale';
import { showsVenueDetails } from '../shared/venue-details';
import { volunteerSignUpsOpen } from '../shared/volunteer-sign-ups-open';
import { VenueComponent } from './venue.component';
import { DataService } from '../shared/data.service';
import { equalTo, orderByChild, query } from 'firebase/database';
import { listResource } from '../realtime-data/firebase';
import { Sponsor, sponsorGroups } from '../shared/sponsor';
import { slugify } from '../shared/slug';
import { conferenceEvent, personRef } from '../shared/event-data';
import { eventDateAnnounced, eventDateDisplay } from '../shared/event-date';

@Component({
  templateUrl: './home.component.html',
  imports: [
    RouterLink,
    ADirective,
    TicketEmbedComponent,
    TicketCheckoutComponent,
    DatePipe,
    VenueComponent,
  ],
  styles: `
    .hero-title {
      margin: 0;
      font-size: inherit;
      line-height: 0;
    }
    .hero-subtitle {
      display: block;
      margin: 4px 0 16px;
      font-size: 22px;
      line-height: 1.3;
      font-weight: 600;
      letter-spacing: 0.5px;
      color: #222;
    }
    .hero-cta {
      margin-top: 16px;
    }
    .featured-speakers {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 24px;
      margin: 24px 0;
    }
    .featured-speakers a {
      display: flex;
      flex-direction: column;
      align-items: center;
      width: 140px;
      text-align: center;
    }
    .featured-speakers img,
    .featured-speakers .no-photo {
      width: 96px;
      height: 96px;
      object-fit: cover;
      border-radius: 50%;
      margin-bottom: 8px;
    }
    .featured-speakers .no-photo {
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--color-surface-strong);
      color: var(--color-text-muted);
      font-family: Montserrat, sans-serif;
      font-size: 28px;
    }
    .hero-deadline {
      margin-top: 8px;
      font-size: 16px;
      color: #222;
    }
  `,
})
export class HomeComponent {
  environment = environment;
  eventDateDisplay = eventDateDisplay;
  eventDateAnnounced = eventDateAnnounced;
  private meta = inject(OurMeta);
  cfpCountdown = cfpCountdown();
  cfp = cfpState();
  dayOf = dayOf();
  showsVenueDetails = showsVenueDetails();
  ticketsOnSale = ticketsOnSale();
  volunteerSignUpsOpen = volunteerSignUpsOpen();
  slugify = slugify;
  ds = inject(DataService);
  noteTicketClick = noteTicketClick;

  private visibleSponsors = listResource<Sponsor>(
    () => query(this.ds.ref('sponsors'), orderByChild('visible'), equalTo(true)),
    '$key',
    { transferKey: `sponsors-${environment.year}` },
  );
  sponsorGroups = computed(() => sponsorGroups(this.visibleSponsors()));

  /** Published speakers; the home page's speakers section appears once there are any. */
  speakers = this.ds.publishedSpeakers;
  featuredSpeakers = this.speakers;

  constructor() {
    // The hero photo is the largest thing on screen, but as a CSS background the browser only
    // finds it after the stylesheet loads. Preloading it from the server-rendered HTML lets
    // the download start right away.
    if (isPlatformServer(inject(PLATFORM_ID))) {
      const doc = inject(DOCUMENT);
      const link = doc.createElement('link');
      link.setAttribute('rel', 'preload');
      link.setAttribute('as', 'image');
      link.setAttribute('href', '/a/images/hero-cover.webp');
      link.setAttribute('fetchpriority', 'high');
      doc.head.appendChild(link);
    }
  }

  /** Event structured data; re-set when the published speakers (its performers) change. */
  private eventData = effect(() => {
    const performers = this.speakers();
    this.meta.setStructuredData({
      '@context': 'https://schema.org',
      ...conferenceEvent(
        { showRegister: this.ds.showRegister() },
        performers.length ? { performer: performers.map(personRef) } : {},
      ),
    });
  });

  /**
   * Published talks with their speakers' names, for the talks section and the hero's counts.
   * Sessions on the "all" track (registration, the welcome, closing remarks) aren't talks.
   */
  talks = computed(() =>
    this.ds
      .publishedSchedule()
      .filter((session) => session.track !== 'all')
      .map((session) => ({
        ...session,
        speakerNames: Object.values(session.speakers ?? {})
          .map((key) => this.ds.speaker(key)?.name)
          .filter(Boolean)
          .join(' & '),
      })),
  );

  initials = (name = '') =>
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();
}

export default HomeComponent;
