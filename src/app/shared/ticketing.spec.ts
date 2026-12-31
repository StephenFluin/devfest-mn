import {
  burndownOrder,
  checkoutSessionParams,
  cleanAttribution,
  confirmationEmail,
  dollars,
  formEncode,
  isPaid,
  nextPriceChange,
  orderFromSession,
  orderSource,
  parseCart,
  priceAt,
  StripeSession,
  TICKET_CODE,
  TicketType,
} from './ticketing';

const general: TicketType = {
  id: 'general',
  name: 'General Admission',
  prices: [{ until: '2027-09-30', cents: 3500 }, { cents: 5000 }],
};
const student: TicketType = {
  id: 'student',
  name: 'Student Admission',
  prices: [{ cents: 2000 }],
  asksSchool: true,
};
const types = [general, student];

/** Noon Central on a day, so the Central date is unambiguous. */
const at = (day: string) => Date.parse(`${day}T18:00:00Z`);

describe('ticket prices', () => {
  it('hold through the last day of a price, Central time, then rise', () => {
    expect(priceAt(general, at('2027-09-01'))).toBe(3500);
    // 11:30pm Central on the last day is already the next day in UTC.
    expect(priceAt(general, Date.parse('2027-10-01T04:30:00Z'))).toBe(3500);
    expect(priceAt(general, Date.parse('2027-10-01T05:30:00Z'))).toBe(5000);
    expect(priceAt(student, at('2027-12-01'))).toBe(2000);
  });

  it('say when the next rise is, if there is one', () => {
    expect(nextPriceChange(general, at('2027-09-01'))).toEqual({
      lastDay: '2027-09-30',
      cents: 5000,
    });
    expect(nextPriceChange(general, at('2027-10-05'))).toBeUndefined();
    expect(nextPriceChange(student, at('2027-09-01'))).toBeUndefined();
  });

  it('print as dollars, with cents only when there are some', () => {
    expect(dollars(5000)).toBe('$50');
    expect(dollars(4491)).toBe('$44.91');
  });
});

describe('parseCart', () => {
  it('keeps the tickets asked for, merging repeats and dropping zeroes', () => {
    expect(
      parseCart(
        [
          { type: 'general', quantity: 1 },
          { type: 'student', quantity: 0 },
          { type: 'general', quantity: 2 },
        ],
        types,
      ),
    ).toEqual([{ type: 'general', quantity: 3 }]);
  });

  it('refuses anything that is not a ticket on sale, in a sensible quantity', () => {
    expect(parseCart(undefined, types)).toBe('Choose at least one ticket');
    expect(parseCart([], types)).toBe('Choose at least one ticket');
    expect(parseCart([{ type: 'general', quantity: 0 }], types)).toBe('Choose at least one ticket');
    expect(parseCart([{ type: 'vip', quantity: 1 }], types)).toBe('That ticket is not on sale');
    expect(parseCart([null], types)).toBe('That ticket is not on sale');
    expect(parseCart([{ type: 'general', quantity: 1.5 }], types)).toMatch(/whole numbers/);
    expect(parseCart([{ type: 'general', quantity: -1 }], types)).toMatch(/whole numbers/);
    expect(parseCart([{ type: 'general', quantity: '2' }], types)).toMatch(/whole numbers/);
    expect(parseCart([{ type: 'general', quantity: 11 }], types)).toMatch(/up to 10/);
  });
});

describe('attribution', () => {
  it('keeps only the known fields, trimmed and capped', () => {
    expect(
      cleanAttribution({
        utm_source: ' linkedin ',
        utm_campaign: 'x'.repeat(300),
        referrer: 'linkedin.com',
        sid: 'abcdef0123456789abcd',
        evil: 'yes',
        utm_medium: 7,
      }),
    ).toEqual({
      utm_source: 'linkedin',
      utm_campaign: 'x'.repeat(100),
      referrer: 'linkedin.com',
      sid: 'abcdef0123456789abcd',
    });
    expect(cleanAttribution({ sid: 'not a session id' })).toEqual({});
    expect(cleanAttribution('nonsense')).toEqual({});
    expect(cleanAttribution(null)).toEqual({});
  });

  it('credits every order to a campaign, a referring site, or direct', () => {
    expect(orderSource({ aff: 'minnestar', referrer: 'mail.google.com' })).toBe('minnestar');
    expect(orderSource({ utm_source: 'LinkedIn', utm_campaign: 'one week' })).toBe(
      'linkedin-one_week',
    );
    expect(orderSource({ referrer: 'www.Google.com' })).toBe('ref-www.google.com');
    expect(orderSource({})).toBe('direct');
  });
});

describe('checkoutSessionParams', () => {
  const options = {
    cart: [
      { type: 'general', quantity: 2 },
      { type: 'student', quantity: 1 },
    ],
    types,
    attribution: { aff: 'minnestar', utm_source: 'minnestar', sid: 'abcdef0123456789abcd' },
    siteUrl: 'https://devfest.mn',
    year: '2027',
    eventName: 'DevFestMN 2027',
    automaticTax: false,
    now: at('2027-09-01'),
  };

  it("charges today's price, worked out on the server", () => {
    const params = checkoutSessionParams(options);
    expect(params.line_items.map((line) => [line.quantity, line.price_data.unit_amount])).toEqual([
      [2, 3500],
      [1, 2000],
    ]);
    expect(params.line_items[0].price_data.product_data.name).toBe(
      'DevFestMN 2027 General Admission',
    );
    expect(checkoutSessionParams({ ...options, now: at('2027-11-01') }).metadata.cart).toBe(
      'general:2:5000,student:1:2000',
    );
  });

  it('carries where the buyer came from, and joins the order to their visit', () => {
    const params = checkoutSessionParams(options);
    expect(params.client_reference_id).toBe('abcdef0123456789abcd');
    expect(params.metadata).toEqual({
      year: '2027',
      cart: 'general:2:3500,student:1:2000',
      source: 'minnestar',
      aff: 'minnestar',
      utm_source: 'minnestar',
    });
    expect(params.success_url).toBe(
      'https://devfest.mn/tickets/thanks?order={CHECKOUT_SESSION_ID}',
    );
  });

  it('asks how they heard, and the school only when a student ticket is in the order', () => {
    expect(checkoutSessionParams(options).custom_fields.map((field) => field.key)).toEqual([
      'heard',
      'school',
    ]);
    const generalOnly = checkoutSessionParams({
      ...options,
      cart: [{ type: 'general', quantity: 1 }],
    });
    expect(generalOnly.custom_fields.map((field) => field.key)).toEqual(['heard']);
  });

  it("applies the campaign's promo code, or else lets the buyer type one", () => {
    expect(checkoutSessionParams(options)).toMatchObject({ allow_promotion_codes: true });
    const withPromo = checkoutSessionParams({ ...options, promotionCodeId: 'promo_123' });
    expect(withPromo).toMatchObject({ discounts: [{ promotion_code: 'promo_123' }] });
    expect(withPromo).not.toHaveProperty('allow_promotion_codes');
  });

  it('adds sales tax on top only when Stripe Tax is switched on', () => {
    expect(checkoutSessionParams(options)).not.toHaveProperty('automatic_tax');
    const taxed = checkoutSessionParams({ ...options, automaticTax: true });
    expect(taxed).toMatchObject({ automatic_tax: { enabled: true } });
    expect(taxed.line_items[0].price_data).toMatchObject({ tax_behavior: 'exclusive' });
  });
});

describe('formEncode', () => {
  it("writes nested values the way Stripe's API reads them", () => {
    expect(
      decodeURIComponent(
        formEncode({
          mode: 'payment',
          line_items: [{ quantity: 2, price_data: { currency: 'usd' } }],
          allow_promotion_codes: true,
          skipped: undefined,
        }),
      ),
    ).toBe(
      'mode=payment&line_items[0][quantity]=2&line_items[0][price_data][currency]=usd&allow_promotion_codes=true',
    );
    expect(formEncode({ name: 'A & B = C' })).toBe('name=A%20%26%20B%20%3D%20C');
  });
});

describe('orderFromSession', () => {
  const session: StripeSession = {
    id: 'cs_test_1',
    created: Date.parse('2027-11-02T03:15:00Z') / 1000,
    livemode: false,
    payment_status: 'paid',
    amount_subtotal: 12000,
    amount_total: 10752,
    total_details: { amount_tax: 1152, amount_discount: 2400 },
    customer_details: { email: 'ada@example.com', name: 'Ada Lovelace' },
    client_reference_id: 'abcdef0123456789abcd',
    custom_fields: [
      { key: 'heard', dropdown: { value: 'friend' } },
      { key: 'school', text: { value: 'University of St. Thomas' } },
    ],
    discounts: [{ promotion_code: { code: 'MINNESTAR' } }],
    metadata: {
      year: '2027',
      cart: 'general:2:5000,student:1:2000',
      source: 'minnestar',
      aff: 'minnestar',
      utm_source: 'minnestar',
    },
  };
  const order = orderFromSession(session, ['AAAAAAAA', 'BBBBBBBB', 'CCCCCCCC']);

  it('keeps what was bought, by whom, and what they paid before tax', () => {
    expect(order).toMatchObject({
      day: '2027-11-01',
      time: '22:15',
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      lines: [
        { type: 'general', quantity: 2, cents: 5000 },
        { type: 'student', quantity: 1, cents: 2000 },
      ],
      paidCents: 9600,
      taxCents: 1152,
      discountCents: 2400,
      promo: 'MINNESTAR',
      live: false,
    });
  });

  it('issues one check-in code per ticket', () => {
    expect(order.tickets).toEqual({
      AAAAAAAA: { type: 'general' },
      BBBBBBBB: { type: 'general' },
      CCCCCCCC: { type: 'student' },
    });
    expect(Object.keys(order.tickets).every((code) => TICKET_CODE.test(code))).toBe(true);
  });

  it('keeps the source, the visit, and the answer to how they heard', () => {
    expect(order).toMatchObject({
      source: 'minnestar',
      heard: 'friend',
      school: 'University of St. Thomas',
      attribution: { aff: 'minnestar', utm_source: 'minnestar', sid: 'abcdef0123456789abcd' },
    });
  });

  it('leaves out what the buyer did not give, since the database refuses undefined', () => {
    const bare = orderFromSession(
      { id: 'cs_1', created: 1, payment_status: 'paid', metadata: { cart: 'general:1:5000' } },
      ['AAAAAAAA'],
    );
    expect(Object.values(bare)).not.toContain(undefined);
    expect(bare).not.toHaveProperty('email');
    expect(bare).not.toHaveProperty('promo');
    expect(bare.source).toBe('direct');
    expect(bare.live).toBe(true);
  });

  it('charts in the burndown beside the Eventbrite orders', () => {
    expect(burndownOrder(order)).toEqual({
      day: '2027-11-01',
      time: '22:15',
      tickets: 3,
      price: 96,
      affiliate: 'minnestar',
    });
  });

  it('issues tickets only once Stripe has the money', () => {
    expect(isPaid(session)).toBe(true);
    expect(isPaid({ ...session, payment_status: 'no_payment_required' })).toBe(true);
    expect(isPaid({ ...session, payment_status: 'unpaid' })).toBe(false);
  });

  it('emails each ticket with its code and QR link', () => {
    const email = confirmationEmail(order, {
      siteUrl: 'https://devfest.mn',
      eventName: 'DevFestMN 2027',
      eventDateDisplay: 'Saturday, December 4',
      venueName: 'Schulze Hall',
      venueAddress: '46 S 11th St, Minneapolis',
      types,
    });
    expect(email.subject).toBe('Your DevFestMN 2027 tickets');
    expect(email.text).toContain(
      'General Admission: AAAAAAAA\n  https://devfest.mn/t/AAAAAAAA.png',
    );
    expect(email.text).toContain('Student Admission: CCCCCCCC');
    expect(email.text).toContain('You paid $107.52, including $11.52 tax.');
  });
});
