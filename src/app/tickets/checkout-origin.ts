/**
 * Remembers how a visitor got to the ticket form, so each order can say where on the site it
 * started: the header's Tickets button, a button on the home page, or a link on another page.
 * Kept in memory only; it describes this page view, not the person.
 */
let current: string | undefined;
let previous: string | undefined;
let clicked: string | undefined;

const pathOf = (url: string) => url.split(/[?#]/)[0] || '/';

/** Call after every completed navigation. */
export function notePage(url: string) {
  const path = pathOf(url);
  if (path === current) return;
  previous = current;
  current = path;
  // A click only counts for the ticket form it leads to.
  if (path !== '/tickets') clicked = undefined;
}

/** Call when a ticket button is clicked: "header", "home-hero", "home-speakers". */
export function noteTicketClick(button: string) {
  clicked = button;
}

/**
 * Where checkout started. `form` is the page whose ticket form was used; `via` is the button that
 * led there, else the page they came from, else "landed" (the visit began on the tickets page) or
 * "scrolled" (they reached the home page's form by themselves).
 */
export function checkoutOrigin(form: 'home' | 'tickets'): { form: string; via: string } {
  const fallback = form === 'home' ? 'scrolled' : (previous ?? 'landed');
  return { form, via: (clicked ?? fallback).slice(0, 100) };
}

/** For tests: forget everything. */
export function resetCheckoutOrigin() {
  current = previous = clicked = undefined;
}
