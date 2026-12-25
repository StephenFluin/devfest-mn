import { affiliateCode, BurndownOrder } from './campaign';
import { CAMPAIGN_FIELDS, SESSION_ID } from './visit-session';

/**
 * Tickets sold by the site itself through Stripe Checkout, in place of Eventbrite. This file is
 * the part with no network or secrets in it: what a ticket costs on a given day, what the browser
 * may ask to buy, what the server asks Stripe for, and the order the server keeps once Stripe says
 * it's paid. The routes that talk to Stripe are in src/stripe-routes.ts.
 */

export interface TicketPrice {
  /** Last day this price applies, YYYY-MM-DD in Central time. The final price has none. */
  until?: string;
  cents: number;
}

export interface TicketType {
  /** Kept on every order, so don't reuse an id for a different kind of ticket. */
  id: string;
  name: string;
  description?: string;
  /** In date order: each price applies through its `until` day, and the last one after that. */
  prices: TicketPrice[];
  /** Ask the buyer which school they attend, as the Eventbrite student ticket did. */
  asksSchool?: boolean;
}

export const MAX_TICKETS_PER_ORDER = 10;

export const centralDay = (ms: number) =>
  new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });

const priceOn = (type: TicketType, day: string) =>
  type.prices.find((price) => !price.until || day <= price.until) ?? type.prices.at(-1)!;

/** What one ticket of this type costs at `now`, in cents. */
export function priceAt(type: TicketType, now = Date.now()): number {
  return priceOn(type, centralDay(now)).cents;
}

/** The last day of the current price and what it rises to, when a rise is scheduled. */
export function nextPriceChange(
  type: TicketType,
  now = Date.now(),
): { lastDay: string; cents: number } | undefined {
  const current = priceOn(type, centralDay(now));
  const next = type.prices.at(type.prices.indexOf(current) + 1);
  return current.until && next && next !== current
    ? { lastDay: current.until, cents: next.cents }
    : undefined;
}

export const dollars = (cents: number) =>
  (cents / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents % 100 ? 2 : 0,
  });

export interface CartLine {
  type: string;
  quantity: number;
}

/** The tickets a checkout request asks for, or a message saying what's wrong with it. */
export function parseCart(input: unknown, types: TicketType[]): CartLine[] | string {
  if (!Array.isArray(input)) return 'Choose at least one ticket';
  const quantities = new Map<string, number>();
  for (const line of input) {
    const type = types.find((candidate) => candidate.id === line?.type);
    const quantity = line?.quantity;
    if (!type) return 'That ticket is not on sale';
    if (!Number.isInteger(quantity) || quantity < 0)
      return 'Ticket quantities must be whole numbers';
    quantities.set(type.id, (quantities.get(type.id) ?? 0) + quantity);
  }
  const cart = [...quantities].filter(([, quantity]) => quantity > 0);
  const total = cart.reduce((sum, [, quantity]) => sum + quantity, 0);
  if (!total) return 'Choose at least one ticket';
  if (total > MAX_TICKETS_PER_ORDER) {
    return `One order can hold up to ${MAX_TICKETS_PER_ORDER} tickets`;
  }
  return cart.map(([type, quantity]) => ({ type, quantity }));
}

/** Answers to "How did you hear about DevFestMN?", a fixed list so the answers can be counted. */
export const HEARD_OPTIONS = [
  { value: 'friend', label: 'A friend or colleague' },
  { value: 'speaker', label: 'A speaker' },
  { value: 'email', label: 'An email from DevFestMN' },
  { value: 'past', label: "I've been before" },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'social', label: 'Other social media' },
  { value: 'search', label: 'A web search' },
  { value: 'ai', label: 'An AI assistant' },
  { value: 'gdg', label: 'GDG or Meetup' },
  { value: 'school', label: 'My school or employer' },
  { value: 'community', label: 'A community newsletter' },
  { value: 'other', label: 'Somewhere else' },
] as const;

const ATTRIBUTION_FIELDS = [
  ...CAMPAIGN_FIELDS,
  'aff',
  'promo',
  'referrer',
  'landing',
  'form',
  'via',
] as const;
export type Attribution = Partial<Record<(typeof ATTRIBUTION_FIELDS)[number] | 'sid', string>>;

/**
 * Where the buyer came from, as the browser reports it: the campaign remembered for 30 days, the
 * site that linked here, the visit's id so the order joins the UTM funnel, and where on the site
 * they started checkout: `form` is the page whose ticket form they used ("home" or "tickets"), and
 * `via` is what took them to it ("header" for the header's Tickets button, the path of the page
 * whose link they followed, such as "/speakers/ada", or "landed" when the visit began there). Anything unexpected
 * is dropped; values are capped because they go into Stripe metadata (500 characters a value).
 */
export function cleanAttribution(input: unknown): Attribution {
  const source = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const clean: Attribution = {};
  for (const field of ATTRIBUTION_FIELDS) {
    const value = source[field];
    if (typeof value === 'string' && value.trim()) clean[field] = value.trim().slice(0, 100);
  }
  if (typeof source['sid'] === 'string' && SESSION_ID.test(source['sid'])) {
    clean.sid = source['sid'];
  }
  return clean;
}

/**
 * The code an order is credited to, as Eventbrite's affiliate code was: the campaign when there is
 * one, otherwise the site that linked here ("ref-linkedin.com"), otherwise "direct". So every order
 * has a source, not only the ones that came through a tagged link.
 */
export function orderSource(attribution: Attribution): string {
  const campaign = affiliateCode(attribution);
  if (campaign) return campaign;
  const referrer = attribution.referrer?.toLowerCase().replace(/[^a-z0-9.-]+/g, '');
  return referrer ? `ref-${referrer}`.slice(0, 50) : 'direct';
}

/** "general:2:5000,student:1:2000": type, quantity and unit price, carried in Stripe metadata. */
const encodeCart = (lines: OrderLine[]) =>
  lines.map((line) => `${line.type}:${line.quantity}:${line.cents}`).join(',');

function decodeCart(encoded: string | undefined): OrderLine[] {
  return (encoded ?? '')
    .split(',')
    .map((part) => part.split(':'))
    .filter((parts) => parts.length === 3)
    .map(([type, quantity, cents]) => ({ type, quantity: Number(quantity), cents: Number(cents) }))
    .filter((line) => line.type && line.quantity > 0 && line.cents >= 0);
}

export interface CheckoutOptions {
  cart: CartLine[];
  types: TicketType[];
  attribution: Attribution;
  siteUrl: string;
  year: string;
  eventName: string;
  /** Have Stripe Tax work out and add sales tax; needs Stripe Tax set up on the account. */
  automaticTax: boolean;
  /** Stripe's id for the campaign's promotion code, when the buyer arrived with one that exists. */
  promotionCodeId?: string;
  now?: number;
}

/**
 * The Checkout Session the server asks Stripe to create
 * (https://docs.stripe.com/api/checkout/sessions/create). Prices are worked out here, on the
 * server, from today's date; the browser only says which tickets and how many.
 */
export function checkoutSessionParams(options: CheckoutOptions) {
  const { cart, types, attribution, siteUrl, year, eventName, automaticTax } = options;
  const lines: OrderLine[] = cart.map((line) => ({
    ...line,
    cents: priceAt(
      types.find((type) => type.id === line.type)!,
      options.now,
    ),
  }));
  const typeOf = (line: OrderLine) => types.find((type) => type.id === line.type)!;
  const { sid, ...campaign } = attribution;
  return {
    mode: 'payment',
    success_url: `${siteUrl}/tickets/thanks?order={CHECKOUT_SESSION_ID}`,
    cancel_url: `${siteUrl}/tickets`,
    line_items: lines.map((line) => ({
      quantity: line.quantity,
      price_data: {
        currency: 'usd',
        unit_amount: line.cents,
        ...(automaticTax && { tax_behavior: 'exclusive' }),
        product_data: {
          name: `${eventName} ${typeOf(line).name}`,
          ...(typeOf(line).description && { description: typeOf(line).description }),
        },
      },
    })),
    ...(automaticTax && { automatic_tax: { enabled: true } }),
    // Stripe takes either a discount applied up front or a box to type a code into, not both.
    ...(options.promotionCodeId
      ? { discounts: [{ promotion_code: options.promotionCodeId }] }
      : { allow_promotion_codes: true }),
    custom_fields: [
      {
        key: 'heard',
        label: { type: 'custom', custom: `How did you hear about ${eventName}?` },
        type: 'dropdown',
        dropdown: { options: HEARD_OPTIONS.map(({ value, label }) => ({ value, label })) },
      },
      ...(lines.some((line) => typeOf(line).asksSchool)
        ? [{ key: 'school', label: { type: 'custom', custom: 'School' }, type: 'text' }]
        : []),
    ],
    ...(sid && { client_reference_id: sid }),
    metadata: { year, cart: encodeCart(lines), source: orderSource(attribution), ...campaign },
  };
}

/** Stripe's API takes form fields, with nesting written as a[b][0][c]=value. */
export function formEncode(value: unknown, prefix = ''): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'object') {
    return `${encodeURIComponent(prefix)}=${encodeURIComponent(String(value))}`;
  }
  return Object.entries(value)
    .map(([key, child]) => formEncode(child, prefix ? `${prefix}[${key}]` : key))
    .filter(Boolean)
    .join('&');
}

/** The parts of a Stripe Checkout Session this site reads. */
export interface StripeSession {
  id: string;
  created: number;
  livemode?: boolean;
  payment_status: string;
  amount_subtotal?: number | null;
  amount_total?: number | null;
  total_details?: { amount_tax?: number; amount_discount?: number } | null;
  customer_details?: { email?: string | null; name?: string | null } | null;
  client_reference_id?: string | null;
  custom_fields?: {
    key: string;
    dropdown?: { value?: string | null } | null;
    text?: { value?: string | null } | null;
  }[];
  discounts?: { promotion_code?: { code?: string } | string | null }[] | null;
  metadata?: Record<string, string> | null;
}

export interface OrderLine extends CartLine {
  /** Unit price before discounts and tax. */
  cents: number;
}

/** One paid order, kept at orders/<year>/<Stripe session id>. Only the server writes these. */
export interface TicketOrder {
  /** When Stripe created the checkout, in ms. */
  created: number;
  day: string;
  time: string;
  email?: string;
  name?: string;
  lines: OrderLine[];
  /** Check-in code of each ticket, and which type it is. */
  tickets: Record<string, { type: string; checkedIn?: number }>;
  /** What the buyer paid for tickets after discounts, before tax, in cents. */
  paidCents: number;
  taxCents: number;
  discountCents: number;
  promo?: string;
  /** Their answer to "How did you hear about DevFestMN?" (a HEARD_OPTIONS value). */
  heard?: string;
  school?: string;
  /** Campaign, referrer or "direct": see orderSource. */
  source: string;
  attribution: Attribution;
  /** False for an order made with Stripe test keys. */
  live: boolean;
  /** When the server saved the order, and when it emailed the tickets, in ms. */
  savedAt?: number;
  emailed?: number;
}

/** Whether Stripe has the money (or the order was free), so tickets can be issued. */
export const isPaid = (session: StripeSession) =>
  session.payment_status === 'paid' || session.payment_status === 'no_payment_required';

/**
 * The order to keep for a paid Checkout Session. `codes` are the check-in codes to issue, one per
 * ticket, made by the server so they can't be guessed.
 */
export function orderFromSession(session: StripeSession, codes: string[]): TicketOrder {
  const metadata = session.metadata ?? {};
  const lines = decodeCart(metadata['cart']);
  const types = lines.flatMap((line) => Array<string>(line.quantity).fill(line.type));
  const created = session.created * 1000;
  const field = (key: string) => {
    const found = session.custom_fields?.find((candidate) => candidate.key === key);
    return (found?.dropdown?.value ?? found?.text?.value ?? undefined)?.slice(0, 200) || undefined;
  };
  const promotion = session.discounts?.[0]?.promotion_code;
  const promo = typeof promotion === 'object' ? promotion?.code : undefined;
  const attribution = cleanAttribution({
    ...metadata,
    sid: session.client_reference_id ?? undefined,
  });
  const tax = session.total_details?.amount_tax ?? 0;
  const optional = {
    email: session.customer_details?.email ?? undefined,
    name: session.customer_details?.name ?? undefined,
    promo,
    heard: field('heard'),
    school: field('school'),
  };
  return {
    created,
    day: centralDay(created),
    time: new Date(created).toLocaleTimeString('en-GB', {
      timeZone: 'America/Chicago',
      hour: '2-digit',
      minute: '2-digit',
    }),
    lines,
    tickets: Object.fromEntries(types.map((type, index) => [codes[index], { type }])),
    paidCents: (session.amount_total ?? 0) - tax,
    taxCents: tax,
    discountCents: session.total_details?.amount_discount ?? 0,
    source: metadata['source'] || orderSource(attribution),
    attribution,
    live: session.livemode !== false,
    // The database refuses undefined, so leave out what the buyer didn't give.
    ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value)),
  };
}

export const ticketCount = (order: Pick<TicketOrder, 'lines'>) =>
  order.lines.reduce((sum, line) => sum + line.quantity, 0);

/** The order as the admin burndown charts it, alongside the orders imported from Eventbrite. */
export function burndownOrder(order: TicketOrder): BurndownOrder {
  return {
    day: order.day,
    time: order.time,
    tickets: ticketCount(order),
    price: order.paidCents / 100,
    affiliate: order.source,
  };
}

/** Check-in codes are 8 of these: no 0/O or 1/I/L, so one can be read aloud at the door. */
export const TICKET_CODE = /^[A-HJKMNP-Z2-9]{8}$/;
export const TICKET_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export interface ConfirmationDetails {
  siteUrl: string;
  eventName: string;
  eventDateDisplay: string;
  venueName: string;
  venueAddress: string;
  types: TicketType[];
}

/** The email that is the buyer's ticket: one check-in code and QR link per ticket. */
export function confirmationEmail(order: TicketOrder, details: ConfirmationDetails) {
  const name = (id: string) => details.types.find((type) => type.id === id)?.name ?? id;
  const count = ticketCount(order);
  const tickets = Object.entries(order.tickets).map(
    ([code, ticket]) => `  ${name(ticket.type)}: ${code}\n  ${details.siteUrl}/t/${code}.png`,
  );
  return {
    subject: `Your ${details.eventName} ${count === 1 ? 'ticket' : 'tickets'}`,
    text: [
      `You're in! See you ${details.eventDateDisplay} at ${details.venueName}, ${details.venueAddress}.`,
      `${count === 1 ? 'This email is your ticket' : 'This email holds your tickets'}. Show the code or its QR code at registration:`,
      tickets.join('\n\n'),
      `You paid ${dollars(order.paidCents + order.taxCents)}` +
        (order.taxCents ? `, including ${dollars(order.taxCents)} tax.` : '.'),
      `Schedule and speakers: ${details.siteUrl}/schedule\nRefund policy: ${details.siteUrl}/refunds`,
      'Know a developer who would enjoy the day? Most people hear about it from someone they know.',
    ].join('\n\n'),
  };
}
