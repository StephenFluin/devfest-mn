import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../environments/environment';
import { DataService } from '../shared/data.service';
import { ticketSalesEnd } from '../shared/event-data';
import { eventDateDisplay } from '../shared/event-date';
import { TicketEmbedComponent } from '../ticket-embed/ticket-embed.component';
import { volunteerSignUpsOpen } from '../shared/volunteer-sign-ups-open';
import { TicketCheckoutComponent } from './ticket-checkout.component';

@Component({
  selector: 'app-tickets',
  imports: [RouterLink, TicketEmbedComponent, TicketCheckoutComponent],
  host: { ngSkipHydration: 'true' },
  template: `
    <section>
      @if (onSale()) {
        <h2>Buy Tickets</h2>
        <p class="ticket-summary">
          <strong>DevFestMN {{ environment.year }}</strong> · {{ eventDateDisplay() }} ·
          {{ environment.venueName }}, Minneapolis
        </p>
        <ul class="ticket-includes">
          <li>Every talk and hands-on workshop, across two tracks</li>
          <li>Catered lunch</li>
          <li>A day with the Twin Cities developer community</li>
        </ul>
        @if (!ds.settings.loaded() && !ds.settings.failed()) {
          <p>Loading tickets...</p>
        } @else if (ds.sellsWithStripe()) {
          <app-ticket-checkout />
        } @else {
          <app-ticket-embed></app-ticket-embed>
        }
        <p class="ticket-links">
          <a routerLink="/speakers">See the speakers and talks</a> ·
          <a routerLink="/refunds">Refund policy</a> ·
          <a routerLink="/conduct">Code of conduct</a>
          @if (volunteerSignUpsOpen()) {
            · <a routerLink="/volunteer">Volunteer for a free ticket</a>
          } @else if (ds.volunteerLink(); as volunteerLink) {
            · <a [href]="volunteerLink">Volunteer for a free ticket</a>
          }
        </p>
      } @else {
        <h2>DevFestMN {{ environment.year }} Has Wrapped Up</h2>
        <p>
          Thanks to everyone who came out on {{ eventDateDisplay() }}! Tickets are no longer on
          sale.
        </p>
        <p class="ticket-links">
          <a routerLink="/speakers">See this year's speakers and talks</a> ·
          <a routerLink="/gallery">Photos from past years</a> ·
          <a [href]="'mailto:' + environment.contactEmail">Get in touch</a>
        </p>
      }
    </section>
  `,
  styles: `
    .ticket-summary {
      margin-bottom: 8px;
    }
    .ticket-includes {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px 24px;
      margin: 0 0 24px;
      padding: 0;
      list-style: none;
      color: var(--color-text-muted);
    }
    .ticket-includes li::before {
      content: '✓ ';
      color: var(--color-heading);
      font-weight: bold;
    }
    .ticket-links {
      font-size: 14px;
    }
  `,
})
export class TicketsComponent {
  environment = environment;
  ds = inject(DataService);
  volunteerSignUpsOpen = volunteerSignUpsOpen();
  /**
   * Whether the event is still ahead, through the end of the event day. Rendered only in the
   * browser (see app.routes.server.ts), so its own clock decides.
   */
  readonly onSale = computed(() => Date.now() <= ticketSalesEnd().getTime());
  readonly eventDateDisplay = eventDateDisplay;
}
