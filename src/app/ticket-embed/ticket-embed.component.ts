import { isPlatformBrowser } from '@angular/common';
import { AfterViewInit, Component, inject, OnDestroy, PLATFORM_ID, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { eventbriteAttribution, trackTicketPurchase } from '../analytics.util';

let nextContainerId = 0;

@Component({
  selector: 'app-ticket-embed',
  imports: [],
  template: `
    <div [id]="containerId"></div>
    @if (!isSecure || loadFailed()) {
      <p>
        @if (!isSecure) {
          Embedded ticket checkout requires HTTPS.
        } @else {
          Unable to load the embedded ticket checkout.
        }
        <a [href]="eventbriteUrl" target="_blank" rel="noopener">Buy tickets on Eventbrite</a>.
      </p>
    }
  `,
  styles: ``,
})
export class TicketEmbedComponent implements AfterViewInit, OnDestroy {
  environment = environment;
  private platformId = inject(PLATFORM_ID);
  private isBrowser = isPlatformBrowser(this.platformId);
  private destroyed = false;
  private created = false;

  readonly containerId = `eventbrite-widget-container-${environment.eventbriteEventId}-${++nextContainerId}`;
  readonly eventbriteUrl = `https://www.eventbrite.com/e/${environment.eventbriteEventId}`;
  isSecure = this.isBrowser && window?.location?.protocol === 'https:';
  loadFailed = signal(false);

  ngAfterViewInit() {
    if (!this.isBrowser || !this.isSecure) {
      return;
    }

    // Dynamically import eb-widget only in browser
    import('../../eb-widget')
      .then(() => {
        if (this.destroyed) return;
        window.EBWidgets.createWidget({
          widgetType: 'checkout',
          eventId: environment.eventbriteEventId,
          ...eventbriteAttribution(),
          iframeContainerId: this.containerId,

          // Optional
          iframeContainerHeight: 600, // Widget height in pixels. Defaults to a minimum of 425px if not provided
          onOrderComplete: trackTicketPurchase, // Method called when an order has successfully completed
        });
        this.created = true;
      })
      .catch((err) => {
        console.error('Unable to load Eventbrite ticket widget', err);
        if (!this.destroyed) {
          this.loadFailed.set(true);
        }
      });
  }

  ngOnDestroy() {
    this.destroyed = true;
    if (this.created) {
      window.EBWidgets?.destroyWidget?.({
        widgetType: 'checkout',
        eventId: environment.eventbriteEventId,
        modal: false,
      });
    }
  }
}
