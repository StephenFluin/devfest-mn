import { Component, inject } from '@angular/core';
import { environment } from '../../environments/environment';
import { DataService } from '../shared/data.service';

@Component({
  selector: 'app-refunds',
  template: `
    <section>
      <h2>Refunds</h2>
      @if (ds.sellsWithStripe()) {
        <p>
          Refunds are available up to 14 days before the event. Write to
          <a [href]="'mailto:' + contactEmail">{{ contactEmail }}</a> from the address you bought
          with, and we'll return the full ticket price to the card you paid with.
        </p>
      } @else {
        <p>
          Refunds are available up to 14 days before the event and are handled 100% through
          Eventbrite. Eventbrite takes a fee of all ticket sales, so we're only able to return the
          ticket price minus any fees they charge (about $5).
        </p>
      }
    </section>
  `,
  styles: ``,
})
export class RefundsComponent {
  ds = inject(DataService);
  contactEmail = environment.contactEmail;
}
