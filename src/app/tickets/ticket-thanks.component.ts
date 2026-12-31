import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { environment } from '../../environments/environment';
import { trackSitePurchase } from '../analytics.util';
import { dollars } from '../shared/ticketing';
import { eventDateDisplay } from '../shared/event-date';

interface PaidOrder {
  email?: string;
  totalCents: number;
  tickets: { code: string; name: string }[];
}

/**
 * Where Stripe sends the buyer once they've paid: /tickets/thanks?order=<checkout session id>.
 * Shows their tickets straight away, in case the email is slow or mistyped. Asking the server for
 * the order also records it, if Stripe's webhook hasn't got there first.
 */
@Component({
  selector: 'app-ticket-thanks',
  imports: [RouterLink],
  template: `
    <section>
      @if (order(); as order) {
        <h2>You're in! See you {{ eventDateDisplay() }}.</h2>
        <p>
          You paid {{ dollars(order.totalCents) }}.
          @if (order.email) {
            We've emailed {{ order.tickets.length === 1 ? 'your ticket' : 'your tickets' }} to
            <strong>{{ order.email }}</strong>.
          }
          Show a code at registration, on your phone or printed.
        </p>
        <ul class="tickets">
          @for (ticket of order.tickets; track ticket.code) {
            <li>
              <img
                [src]="'/t/' + ticket.code + '.png'"
                width="160"
                height="160"
                [alt]="'QR code for ticket ' + ticket.code"
              />
              <strong>{{ ticket.code }}</strong>
              <span>{{ ticket.name }}</span>
            </li>
          }
        </ul>
        <p class="ticket-links">
          <a routerLink="/schedule">Schedule</a> · <a routerLink="/speakers">Speakers</a> ·
          <a routerLink="/refunds">Refund policy</a>
        </p>
      } @else if (error()) {
        <h2>We couldn't load your order</h2>
        <p>
          {{ error() }} If you paid, your tickets are on their way by email. Anything wrong? Write
          to <a [href]="'mailto:' + environment.contactEmail">{{ environment.contactEmail }}</a>.
        </p>
      } @else {
        <h2>Finding your tickets…</h2>
      }
    </section>
  `,
  styles: `
    .tickets {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 24px;
      margin: 24px 0;
      padding: 0;
      list-style: none;
    }
    .tickets li {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
    }
    .tickets img {
      background: #fff;
      border-radius: 8px;
    }
    .tickets strong {
      font-family: monospace;
      font-size: 20px;
      letter-spacing: 2px;
    }
    .tickets span,
    .ticket-links {
      font-size: 14px;
      color: var(--color-text-muted);
    }
  `,
})
export class TicketThanksComponent {
  environment = environment;
  eventDateDisplay = eventDateDisplay;
  dollars = dollars;
  order = signal<PaidOrder | undefined>(undefined);
  error = signal('');

  constructor() {
    const id = inject(ActivatedRoute).snapshot.queryParamMap.get('order') ?? '';
    this.load(id);
  }

  private async load(id: string) {
    try {
      const response = await fetch(`/api/tickets/order/${encodeURIComponent(id)}`);
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? 'Something went wrong');
      this.order.set(result);
      trackSitePurchase(id, result.totalCents);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Something went wrong';
      this.error.set(`${message}.`);
    }
  }
}
