/** Stripe refuses to vouch for an event older than this, so a captured request can't be replayed. */
const TOLERANCE_SECONDS = 300;

/** HMAC-SHA256 as lowercase hex, with Web Crypto so it runs on the server and in the unit tests. */
async function hmacHex(secret: string, message: string): Promise<string> {
  const encode = (text: string) => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey(
    'raw',
    encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encode(message));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

/** Compares without stopping at the first difference, so timing says nothing about the match. */
function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

/** Stripe's `Stripe-Signature` value for a payload, as sent with every webhook. */
export async function stripeSignature(payload: string, secret: string, timestamp: number) {
  return `t=${timestamp},v1=${await hmacHex(secret, `${timestamp}.${payload}`)}`;
}

/**
 * Whether a webhook really came from Stripe: the header carries a timestamp and an HMAC-SHA256 of
 * "<timestamp>.<raw body>" keyed with the endpoint's signing secret
 * (https://docs.stripe.com/webhooks#verify-manually). The body must be the bytes as received.
 */
export async function verifyStripeSignature(
  payload: string,
  header: string | undefined,
  secret: string,
  now = Date.now(),
): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(',').map((part) => part.trim().split('='));
  const timestamp = Number(parts.find(([name]) => name === 't')?.[1]);
  if (!Number.isFinite(timestamp) || Math.abs(now / 1000 - timestamp) > TOLERANCE_SECONDS) {
    return false;
  }
  const expected = await hmacHex(secret, `${timestamp}.${payload}`);
  // Several v1 signatures appear while a signing secret is being rolled; any one may match.
  return parts.some(([name, value]) => name === 'v1' && !!value && sameText(value, expected));
}
