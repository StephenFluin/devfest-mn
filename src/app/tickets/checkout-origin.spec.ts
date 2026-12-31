import { checkoutOrigin, notePage, noteTicketClick, resetCheckoutOrigin } from './checkout-origin';

describe('checkoutOrigin', () => {
  beforeEach(resetCheckoutOrigin);

  it("credits the header's Tickets button", () => {
    notePage('/schedule');
    noteTicketClick('header');
    notePage('/tickets');
    expect(checkoutOrigin('tickets')).toEqual({ form: 'tickets', via: 'header' });
  });

  it('credits the page whose link led to the tickets page', () => {
    notePage('/speakers/ada-lovelace?utm_source=x');
    notePage('/tickets');
    expect(checkoutOrigin('tickets')).toEqual({ form: 'tickets', via: '/speakers/ada-lovelace' });
  });

  it('says when the visit began on the tickets page', () => {
    notePage('/tickets?utm_source=newsletter');
    expect(checkoutOrigin('tickets')).toEqual({ form: 'tickets', via: 'landed' });
  });

  it('tells a home page button from scrolling to the form', () => {
    notePage('/');
    expect(checkoutOrigin('home')).toEqual({ form: 'home', via: 'scrolled' });
    noteTicketClick('home-hero');
    notePage('/#tickets');
    expect(checkoutOrigin('home')).toEqual({ form: 'home', via: 'home-hero' });
  });

  it('forgets a click once the visitor goes somewhere else', () => {
    notePage('/');
    noteTicketClick('header');
    notePage('/tickets');
    notePage('/schedule');
    notePage('/tickets');
    expect(checkoutOrigin('tickets')).toEqual({ form: 'tickets', via: '/schedule' });
  });
});
