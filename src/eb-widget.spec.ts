import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {} from './app/analytics.util';

const EVENT_ID = '1996529152440';

describe('EBWidgets modal & inline coexistence', () => {
  beforeAll(async () => {
    await import('./eb-widget');
  });

  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    document.body.innerHTML = `
      <button id="global-ticket-button" type="button">Tickets</button>
      <div id="inline-container"></div>
    `;
    document.body.style.overflow = '';
    document.body.style.position = '';
  });

  afterEach(() => {
    consoleError.mockRestore();
    window.EBWidgets.destroyWidget?.({ widgetType: 'checkout', eventId: EVENT_ID, modal: true });
    window.EBWidgets.destroyWidget?.({ widgetType: 'checkout', eventId: EVENT_ID, modal: false });
    document.getElementById('eventbrite-widget-modal-overlay')?.remove();
    document.getElementById(`eventbrite-widget-modal-${EVENT_ID}`)?.remove();
  });

  function sendEventbriteMessage(data: Record<string, unknown>, source: MessageEventSource | null) {
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://www.eventbrite.com',
        data,
        source,
      }),
    );
  }

  it('keeps inline container resizing working after creating a modal widget for the same event', () => {
    const inlineComplete = vi.fn();
    const modalComplete = vi.fn();

    window.EBWidgets.createWidget({
      widgetType: 'checkout',
      eventId: EVENT_ID,
      iframeContainerId: 'inline-container',
      iframeContainerHeight: 600,
      onOrderComplete: inlineComplete,
    });

    window.EBWidgets.createWidget({
      widgetType: 'checkout',
      eventId: EVENT_ID,
      modal: true,
      modalTriggerElementId: 'global-ticket-button',
      onOrderComplete: modalComplete,
    });

    const container = document.getElementById('inline-container')!;
    const inlineIframe = container.querySelector('iframe')!;
    expect(inlineIframe).toBeTruthy();

    sendEventbriteMessage(
      {
        widgetType: 'checkout',
        eventId: EVENT_ID,
        messageName: 'widgetRenderComplete',
        widgetHeight: 520,
      },
      inlineIframe.contentWindow,
    );
    expect(container.style.height).toBe('600px');

    sendEventbriteMessage(
      { widgetType: 'checkout', eventId: EVENT_ID, messageName: 'backToTicketSelection' },
      inlineIframe.contentWindow,
    );
    expect(container.style.height).toBe('520px');

    sendEventbriteMessage(
      { widgetType: 'checkout', eventId: EVENT_ID, messageName: 'orderComplete', orderId: 'ORD-1' },
      inlineIframe.contentWindow,
    );
    expect(inlineComplete).toHaveBeenCalledWith({ orderId: 'ORD-1' });
    expect(modalComplete).not.toHaveBeenCalled();
  });

  it('keeps modal open/close and body scroll restoration working after creating an inline widget', () => {
    const modalClose = vi.fn();
    const modalComplete = vi.fn();
    const inlineComplete = vi.fn();

    window.EBWidgets.createWidget({
      widgetType: 'checkout',
      eventId: EVENT_ID,
      modal: true,
      modalTriggerElementId: 'global-ticket-button',
      onWidgetModalClose: modalClose,
      onOrderComplete: modalComplete,
    });

    window.EBWidgets.createWidget({
      widgetType: 'checkout',
      eventId: EVENT_ID,
      iframeContainerId: 'inline-container',
      iframeContainerHeight: 600,
      onOrderComplete: inlineComplete,
    });

    document.body.style.overflow = 'auto';
    document.getElementById('global-ticket-button')!.click();

    const modalIframe = document.getElementById(
      `eventbrite-widget-modal-${EVENT_ID}`,
    ) as HTMLIFrameElement;
    expect(modalIframe).toBeTruthy();
    expect(document.body.style.overflow).toBe('hidden');

    sendEventbriteMessage(
      { widgetType: 'checkout', eventId: EVENT_ID, messageName: 'orderComplete', orderId: 'ORD-2' },
      modalIframe.contentWindow,
    );
    expect(modalComplete).toHaveBeenCalledWith({ orderId: 'ORD-2' });
    expect(inlineComplete).not.toHaveBeenCalled();

    sendEventbriteMessage(
      { widgetType: 'checkout', eventId: EVENT_ID, messageName: 'widgetModalClose' },
      modalIframe.contentWindow,
    );
    expect(document.getElementById(`eventbrite-widget-modal-${EVENT_ID}`)).toBeNull();
    expect(document.body.style.overflow).toBe('auto');
    expect(modalClose).toHaveBeenCalledTimes(1);
    // Inline embed remains intact after closing modal
    expect(document.getElementById('inline-container')!.querySelector('iframe')).toBeTruthy();
  });

  it('does not create duplicate overlays or click listeners and destroys modes independently', () => {
    window.EBWidgets.createWidget({
      widgetType: 'checkout',
      eventId: EVENT_ID,
      modal: true,
      modalTriggerElementId: 'global-ticket-button',
    });
    window.EBWidgets.createWidget({
      widgetType: 'checkout',
      eventId: EVENT_ID,
      modal: true,
      modalTriggerElementId: 'global-ticket-button',
    });
    window.EBWidgets.createWidget({
      widgetType: 'checkout',
      eventId: EVENT_ID,
      iframeContainerId: 'inline-container',
    });

    expect(document.querySelectorAll('#eventbrite-widget-modal-overlay').length).toBe(1);

    // Destroying inline widget does not disturb modal widget
    window.EBWidgets.destroyWidget?.({ widgetType: 'checkout', eventId: EVENT_ID, modal: false });
    expect(document.getElementById('inline-container')!.querySelector('iframe')).toBeNull();

    document.getElementById('global-ticket-button')!.click();
    expect(document.getElementById(`eventbrite-widget-modal-${EVENT_ID}`)).toBeTruthy();
  });
});
