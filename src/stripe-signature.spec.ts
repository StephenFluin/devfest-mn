import { stripeSignature, verifyStripeSignature } from './stripe-signature';

describe('verifyStripeSignature', () => {
  const secret = 'whsec_test';
  const payload = '{"type":"checkout.session.completed"}';
  const now = 1_800_000_000_000;
  let header: string;
  beforeAll(async () => {
    header = await stripeSignature(payload, secret, now / 1000);
  });

  it('accepts a payload signed with the endpoint secret', async () => {
    expect(await verifyStripeSignature(payload, header, secret, now)).toBe(true);
  });

  it('accepts any of several signatures, as sent while a secret is rolled', async () => {
    expect(
      await verifyStripeSignature(payload, `${header},v1=${'0'.repeat(64)}`, secret, now),
    ).toBe(true);
  });

  it('refuses a changed payload, another secret, or a missing header', async () => {
    expect(await verifyStripeSignature(payload + ' ', header, secret, now)).toBe(false);
    expect(await verifyStripeSignature(payload, header, 'whsec_other', now)).toBe(false);
    expect(await verifyStripeSignature(payload, undefined, secret, now)).toBe(false);
    expect(await verifyStripeSignature(payload, 'nonsense', secret, now)).toBe(false);
    expect(await verifyStripeSignature(payload, header, '', now)).toBe(false);
  });

  it('refuses a signature more than five minutes old', async () => {
    expect(await verifyStripeSignature(payload, header, secret, now + 4 * 60_000)).toBe(true);
    expect(await verifyStripeSignature(payload, header, secret, now + 6 * 60_000)).toBe(false);
  });
});
