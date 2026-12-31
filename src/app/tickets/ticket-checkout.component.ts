import { Component, computed, input, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { storedAttribution } from '../analytics.util';
import {
  dollars,
  MAX_TICKETS_PER_ORDER,
  nextPriceChange,
  priceAt,
  TicketType,
} from '../shared/ticketing';
import { checkoutAttribution } from '../visit-tracker';
import { checkoutOrigin } from './checkout-origin';

/**
 * The site's own ticket form, shown in place of the Eventbrite widget while Site settings says to
 * sell with Stripe. The buyer picks how many of each ticket, and the server sends them to Stripe's
 * payment page with today's prices and where they came from (see src/stripe-routes.ts).
 */
@Component({
  selector: 'app-ticket-checkout',
  template: `
    <form class="ticket-checkout" (submit)="checkout($event)">
      @for (ticket of tickets; track ticket.type.id) {
        <div class="ticket">
          <div class="about">
            <label [for]="'quantity-' + ticket.type.id">{{ ticket.type.name }}</label>
            @if (ticket.type.description) {
              <p>{{ ticket.type.description }}</p>
            }
            @if (ticket.rise; as rise) {
              <p class="rise">{{ rise }}</p>
            }
          </div>
          <span class="price">{{ dollars(ticket.cents) }}</span>
          <select [id]="'quantity-' + ticket.type.id" (change)="setQuantity(ticket.type, $event)">
            @for (quantity of quantityChoices; track quantity) {
              <option
                [value]="quantity"
                [selected]="quantity === (quantities()[ticket.type.id] ?? 0)"
              >
                {{ quantity }}
              </option>
            }
          </select>
        </div>
      }
      <p class="total" aria-live="polite">
        <strong>Total: {{ dollars(total()) }}</strong>
        <span> plus any sales tax</span>
      </p>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
      <button type="submit" [disabled]="!count() || sending()">
        {{ sending() ? 'Opening payment…' : 'Continue to payment' }}
      </button>
      <p class="note">
        @if (promo) {
          If your code {{ promo }} is valid for this order, it's applied on the next page.
        } @else {
          Have a promo code? Enter it on the next page.
        }
        Payment is handled by Stripe.
      </p>
    </form>
  `,
  styles: `
    .ticket-checkout {
      max-width: 560px;
      margin: 0 auto;
      text-align: left;
    }
    .ticket {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 16px 0;
      border-bottom: 1px solid var(--color-border);
    }
    .about {
      flex: 1;
    }
    label {
      font-weight: bold;
      color: var(--color-heading);
    }
    .about p {
      margin: 4px 0 0;
      font-size: 14px;
      color: var(--color-text-muted);
    }
    .price {
      font-size: 20px;
      font-weight: bold;
    }
    select {
      font: inherit;
      padding: 8px;
      min-width: 64px;
    }
    .total {
      margin: 16px 0;
      text-align: right;
    }
    .total span,
    .note {
      font-size: 14px;
      color: var(--color-text-muted);
    }
    button {
      display: block;
      width: 100%;
      margin: 0;
    }
    .note {
      text-align: center;
    }
    .error {
      color: var(--color-error, #b3261e);
    }
  `,
})
export class TicketCheckoutComponent {
  dollars = dollars;
  /** Which page this form is on, kept on the order. */
  form = input<'home' | 'tickets'>('tickets');
  readonly quantityChoices = Array.from({ length: MAX_TICKETS_PER_ORDER + 1 }, (_, i) => i);
  readonly promo = promoCode(storedAttribution());

  readonly tickets = environment.ticketTypes.map((type) => {
    const rise = nextPriceChange(type);
    return {
      type,
      cents: priceAt(type),
      rise: rise && `${dollars(rise.cents)} after ${displayDay(rise.lastDay)}`,
    };
  });

  quantities = signal<Record<string, number>>({ [environment.ticketTypes[0]?.id]: 1 });
  count = computed(() => Object.values(this.quantities()).reduce((sum, n) => sum + n, 0));
  total = computed(() =>
    this.tickets.reduce(
      (sum, ticket) => sum + ticket.cents * (this.quantities()[ticket.type.id] ?? 0),
      0,
    ),
  );
  sending = signal(false);
  error = signal('');

  setQuantity(type: TicketType, event: Event) {
    const quantity = Number((event.target as HTMLSelectElement).value);
    this.quantities.update((quantities) => ({ ...quantities, [type.id]: quantity }));
  }

  async checkout(event: Event) {
    event.preventDefault();
    if (this.sending() || !this.count()) return;
    this.sending.set(true);
    this.error.set('');
    try {
      const response = await fetch('/api/tickets/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cart: Object.entries(this.quantities()).map(([type, quantity]) => ({ type, quantity })),
          attribution: { ...checkoutAttribution(), ...checkoutOrigin(this.form()) },
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.url) {
        throw new Error(result.error ?? 'Unable to start checkout. Please try again.');
      }
      window.location.assign(result.url);
    } catch (error) {
      this.error.set(
        error instanceof Error ? error.message : 'Unable to start checkout. Please try again.',
      );
      this.sending.set(false);
    }
  }
}

const promoCode = (attribution: Record<string, string>) =>
  attribution['promo']?.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 30);

/** "September 30" for 2027-09-30. */
function displayDay(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}
