import { signal } from '@angular/core';
import { Session } from '../shared/data.service';
import { useEventDate } from '../shared/event-date';
import {
  adminStartPage,
  cfpAnnounced,
  eventHasCome,
  hasSessions,
  hasTicketSales,
  sellingTickets,
} from './page-stages';

const data = ({ selling = false, stripe = false, sessions = 0, cfpCloses = '' } = {}) => ({
  showRegister: signal(selling),
  sellsWithStripe: signal(stripe),
  cfpCloses: signal(cfpCloses),
  schedule: signal(Array.from({ length: sessions }, () => ({}) as Session)),
});

describe('when admin pages join the menu', () => {
  beforeEach(() => useEventDate('2027-12-04'));
  afterEach(() => useEventDate(undefined));

  it('shows ticket sales once there is an Eventbrite event, on sale or not', () => {
    expect(hasTicketSales(data(), '')).toBe(false);
    expect(hasTicketSales(data({ selling: true }), '')).toBe(false);
    expect(hasTicketSales(data(), '123')).toBe(true);
  });

  it('shows ticket sales without an Eventbrite event while Stripe sells them', () => {
    expect(hasTicketSales(data({ selling: true, stripe: true }), '')).toBe(true);
    expect(hasTicketSales(data({ stripe: true }), '')).toBe(false);
  });

  it('shows campaigns and the UTM funnel while tickets are on sale', () => {
    expect(sellingTickets(data({ selling: true }))).toBe(true);
    expect(sellingTickets(data())).toBe(false);
  });

  it('shows proposals once the call for speakers has a close date', () => {
    expect(cfpAnnounced(data())).toBe(false);
    expect(cfpAnnounced(data({ cfpCloses: '2027-10-01' }))).toBe(true);
  });

  it('shows rooms and the schedule once there is a session', () => {
    expect(hasSessions(data())).toBe(false);
    expect(hasSessions(data({ sessions: 1 }))).toBe(true);
  });

  it('shows feedback and scores from midnight in Minneapolis on the event day', () => {
    expect(eventHasCome(Date.parse('2027-12-03T23:59:59-06:00'))).toBe(false);
    expect(eventHasCome(Date.parse('2027-12-04T00:00:00-06:00'))).toBe(true);
    expect(eventHasCome(Date.parse('2028-01-10T12:00:00-06:00'))).toBe(true);
  });

  it('opens /admin on ticket sales only when they are in the menu, and until the event', () => {
    const before = Date.parse('2027-10-01T12:00:00-05:00');
    const after = Date.parse('2027-12-04T08:00:00-06:00');
    expect(adminStartPage(data(), before, '')).toBe('settings');
    expect(adminStartPage(data(), before, '123')).toBe('burndown');
    expect(adminStartPage(data(), after, '123')).toBe('settings');
  });
});
