import express, { type Express } from 'express';
import { randomInt } from 'node:crypto';
import QRCode from 'qrcode';
import { environment } from './environments/environment';
import { ticketsOnSaleAt } from './app/shared/event-data';
import type { Settings } from './app/shared/data.service';
import {
  burndownOrder,
  checkoutSessionParams,
  cleanAttribution,
  confirmationEmail,
  formEncode,
  isPaid,
  orderFromSession,
  parseCart,
  StripeSession,
  TICKET_CODE,
  TICKET_CODE_ALPHABET,
  ticketCount,
  TicketOrder,
} from './app/shared/ticketing';
import { PROMO_CODE } from './app/shared/campaign';
import { createMailer } from './mailer';
import { publicDatabase, rateLimiter, readJson, serviceDatabase } from './server-helpers';
import { svgToPng } from './speaker-card';
import { verifyStripeSignature } from './stripe-signature';
import { eventDateDisplay } from './app/shared/event-date';

/**
 * Ticket sales through Stripe Checkout (https://docs.stripe.com/payments/checkout), in place of
 * Eventbrite, while the admins' "Sell tickets with" setting says Stripe.
 *
 * The buyer picks tickets on /tickets, the server creates a Checkout Session at today's prices and
 * sends them to Stripe's hosted payment page, so no card details ever touch this site. Once Stripe
 * says the session is paid (by webhook, and again when the buyer lands back on /tickets/thanks,
 * whichever is first), the server keeps the order at orders/<year>/<session id>, adds it to the
 * burndown and to the buyer's visit in the UTM funnel, and emails the tickets.
 *
 * Environment: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET (the signing secret of the webhook endpoint
 * /api/stripe/webhook), and STRIPE_AUTOMATIC_TAX=true once Stripe Tax is set up on the account.
 * STRIPE_API_BASE points the server at a stand-in for Stripe in tests, and STRIPE_RETURN_BASE sends
 * buyers back to somewhere other than the live site (http://localhost:4200 in development).
 */
export function addStripeRoutes(app: Express) {
  const year = environment.year;
  const eventName = `${environment.siteName} ${year}`;
  const EMAIL_RETRY_AFTER = 2 * 60_000;
  const SESSION_ID = /^cs_(?:test|live)_[A-Za-z0-9]{8,200}$/;

  const env = (name: string) => {
    if (!process.env[name]) {
      try {
        process.loadEnvFile();
      } catch {
        // No .env file; callers report what's missing.
      }
    }
    return process.env[name];
  };

  async function stripe<T>(path: string, body?: unknown): Promise<T> {
    const key = env('STRIPE_SECRET_KEY');
    if (!key) throw new Error('STRIPE_SECRET_KEY is not configured');
    const base = process.env['STRIPE_API_BASE'] ?? 'https://api.stripe.com';
    const response = await fetch(`${base}/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      ...(body ? { body: formEncode(body) } : {}),
    });
    if (!response.ok) {
      throw new Error(`Stripe responded with ${response.status}: ${await response.text()}`);
    }
    return response.json();
  }

  /** The session with its promo code spelled out, which a webhook's copy doesn't include. */
  const loadSession = (id: string) =>
    stripe<StripeSession>(`checkout/sessions/${id}?expand[]=discounts.promotion_code`).catch(() =>
      stripe<StripeSession>(`checkout/sessions/${id}`),
    );

  /** Stripe's id for a promo code the buyer arrived with, if Stripe has one by that name. */
  async function promotionCodeId(code: string | undefined): Promise<string | undefined> {
    if (!code || !PROMO_CODE.test(code)) return undefined;
    try {
      const found = await stripe<{ data: { id: string }[] }>(
        `promotion_codes?code=${encodeURIComponent(code)}&active=true&limit=1`,
      );
      return found.data[0]?.id;
    } catch (error) {
      console.error('Error looking up promo code:', error);
      return undefined;
    }
  }

  const ticketCode = () =>
    Array.from(
      { length: 8 },
      () => TICKET_CODE_ALPHABET[randomInt(TICKET_CODE_ALPHABET.length)],
    ).join('');

  /**
   * Keeps a paid session as an order, once: the webhook and the buyer's return to the site both
   * call this, often within a second of each other, so the write only goes through if no order is
   * there yet (a conditional write on the path's ETag) and the loser reads the winner's order.
   */
  async function fulfil(session: StripeSession): Promise<TicketOrder> {
    const types = environment.ticketTypes;
    const draft = orderFromSession(session, []);
    const order = orderFromSession(session, Array.from({ length: ticketCount(draft) }, ticketCode));
    const db = await serviceDatabase();
    if (!db) {
      // Off Google Cloud with no emulator there's nowhere to keep it; fine for trying checkout out.
      console.warn('Order not saved (no database credentials):', session.id);
      return order;
    }
    const path = `orders/${year}/${session.id}`;
    const existing = await db(path, { headers: { 'X-Firebase-ETag': 'true' } });
    let saved = await readJson<TicketOrder | null>(existing);
    let isNew = false;
    if (!saved) {
      const write = await db(path, {
        method: 'PUT',
        headers: { 'if-match': existing.headers.get('ETag') ?? 'null_etag' },
        body: JSON.stringify({ ...order, savedAt: Date.now() }),
      });
      if (write.status === 412) {
        saved = await readJson<TicketOrder>(db(path));
      } else if (!write.ok) {
        throw new Error(`Firebase responded with ${write.status}: ${await write.text()}`);
      } else {
        saved = order;
        isNew = true;
        await recordSale(db, session.id, order);
      }
    }
    // Whoever saved the order emails it. Anyone arriving later only steps in once the first
    // attempt has clearly failed, so the buyer never gets the same tickets twice.
    const retry = !saved.emailed && Date.now() - (saved.savedAt ?? 0) > EMAIL_RETRY_AFTER;
    if (saved.email && (isNew || retry)) {
      try {
        await createMailer().send({
          to: saved.email,
          replyTo: environment.contactEmail,
          ...confirmationEmail(saved, {
            siteUrl: environment.siteUrl,
            eventName,
            eventDateDisplay: eventDateDisplay(),
            venueName: environment.venueName,
            venueAddress: environment.venueAddress,
            types,
          }),
        });
        await db(`${path}/emailed`, { method: 'PUT', body: String(Date.now()) });
      } catch (error) {
        // The order stands; Stripe's next delivery of the event, or the buyer's return, tries again.
        console.error('Error emailing tickets:', error);
      }
    }
    return saved;
  }

  /** Adds a new order to the admin burndown and to the buyer's visit in the UTM funnel. */
  async function recordSale(
    db: NonNullable<Awaited<ReturnType<typeof serviceDatabase>>>,
    id: string,
    order: TicketOrder,
  ) {
    // Orders made with Stripe's test keys aren't sales.
    if (!order.live) return;
    try {
      await readJson(
        db(`burndown/${year}/siteOrders/${id}`, {
          method: 'PUT',
          body: JSON.stringify(burndownOrder(order)),
        }),
      );
      const sid = order.attribution.sid;
      if (sid && (await readJson(db(`analytics/${year}/sessions/${sid}/start`)))) {
        await readJson(
          db(`analytics/${year}/sessions/${sid}`, {
            method: 'PATCH',
            body: JSON.stringify({ engaged: true, [`orders/${id}`]: true }),
          }),
        );
      }
    } catch (error) {
      console.error('Error recording the sale for the admin pages:', error);
    }
  }

  const checkoutLimit = rateLimiter(60, 60_000, 'checkouts');

  app.post('/api/tickets/checkout', express.json({ limit: '8kb' }), async (req, res) => {
    try {
      if (!checkoutLimit(res)) return;
      const settings =
        (await readJson<Settings | null>(publicDatabase(`devfest${year}/settings`))) ?? {};
      if (
        settings.ticketProvider !== 'stripe' ||
        !ticketsOnSaleAt(settings.showRegister !== false)
      ) {
        res.status(409).json({ error: 'Tickets are not on sale here right now' });
        return;
      }
      if (!env('STRIPE_SECRET_KEY')) {
        res.status(503).json({ error: 'Ticket sales are not set up yet' });
        return;
      }
      const cart = parseCart(req.body?.cart, environment.ticketTypes);
      if (typeof cart === 'string') {
        res.status(400).json({ error: cart });
        return;
      }
      const attribution = cleanAttribution(req.body?.attribution);
      const createSession = (promotionCodeId?: string) =>
        stripe<{ url: string }>(
          'checkout/sessions',
          checkoutSessionParams({
            cart,
            types: environment.ticketTypes,
            attribution,
            siteUrl: process.env['STRIPE_RETURN_BASE'] ?? environment.siteUrl,
            year,
            eventName,
            automaticTax: env('STRIPE_AUTOMATIC_TAX') === 'true',
            promotionCodeId,
          }),
        );
      const promotion = await promotionCodeId(attribution.promo);
      const session = await createSession(promotion).catch((error) => {
        // Stripe refuses a code this order doesn't qualify for (a minimum, say). The browser
        // remembers the code for 30 days, so don't let it stop the buyer paying.
        if (!promotion) throw error;
        console.warn('Checking out without the promo code:', error);
        return createSession();
      });
      res.json({ url: session.url });
    } catch (error) {
      console.error('Error starting checkout:', error);
      res.status(502).json({ error: 'Unable to start checkout. Please try again.' });
    }
  });

  /**
   * Stripe calls this when a checkout is paid. Anything but a 2xx makes Stripe try again later, for
   * up to three days, so a failure to save the order isn't lost.
   */
  app.post('/api/stripe/webhook', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
    try {
      const secret = env('STRIPE_WEBHOOK_SECRET');
      const payload = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
      if (!secret || !(await verifyStripeSignature(payload, req.get('Stripe-Signature'), secret))) {
        res.status(400).json({ error: 'Bad signature' });
        return;
      }
      const event: { type: string; data: { object: StripeSession } } = JSON.parse(payload);
      const paidEvents = ['checkout.session.completed', 'checkout.session.async_payment_succeeded'];
      const session = event.data?.object;
      // One Stripe account may sell other things, and other years, so only take our own sessions.
      if (
        paidEvents.includes(event.type) &&
        SESSION_ID.test(session?.id ?? '') &&
        session.metadata?.['year'] === year &&
        isPaid(session)
      ) {
        await fulfil(await loadSession(session.id));
      }
      res.json({ received: true });
    } catch (error) {
      console.error('Error handling Stripe webhook:', error);
      res.status(500).json({ error: 'Unable to record the order' });
    }
  });

  const orderLimit = rateLimiter(120, 60_000, 'requests');

  /**
   * The buyer's tickets, for the page Stripe sends them back to. The session id in that link is
   * long and random, and only the buyer has it.
   */
  app.get('/api/tickets/order/:id', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (!orderLimit(res)) return;
      if (!SESSION_ID.test(req.params.id)) {
        res.status(404).json({ error: 'No such order' });
        return;
      }
      const session = await loadSession(req.params.id);
      if (session.metadata?.['year'] !== year) {
        res.status(404).json({ error: 'No such order' });
        return;
      }
      if (!isPaid(session)) {
        res.status(402).json({ error: 'This order has not been paid' });
        return;
      }
      const order = await fulfil(session);
      const name = (id: string) =>
        environment.ticketTypes.find((type) => type.id === id)?.name ?? id;
      res.json({
        email: order.email,
        totalCents: order.paidCents + order.taxCents,
        tickets: Object.entries(order.tickets).map(([code, ticket]) => ({
          code,
          name: name(ticket.type),
        })),
      });
    } catch (error) {
      console.error('Error loading order:', error);
      res.status(502).json({ error: 'Unable to load your order' });
    }
  });

  /** A ticket's check-in code as a QR code, linked from the confirmation email. */
  app.get('/t/:file', async (req, res) => {
    try {
      const code = req.params.file.match(/^(.+)\.png$/)?.[1] ?? '';
      if (!TICKET_CODE.test(code)) {
        res.status(404).end();
        return;
      }
      const svg = await QRCode.toString(code, {
        type: 'svg',
        errorCorrectionLevel: 'M',
        margin: 2,
      });
      res.set('Cache-Control', 'private, max-age=86400');
      res.set('X-Robots-Tag', 'noindex');
      res.type('image/png').send(Buffer.from(await svgToPng(svg, 600)));
    } catch (error) {
      console.error('Error drawing ticket QR code:', error);
      res.status(500).end();
    }
  });
}
