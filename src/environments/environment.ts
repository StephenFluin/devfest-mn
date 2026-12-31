import type { TicketType } from '../app/shared/ticketing';

/**
 * Settings fixed at build time. Changing one takes a deploy.
 *
 * Settings admins change during the year live in the database instead, on the admin Site settings
 * page (/admin/settings): the event date, the preview banner, the call for speakers' dates and form (cfpOpens, cfpCloses, cfpLink),
 * ticket sales (showRegister), the volunteer sign-up and survey links, announcing the schedule, the
 * Sponsor link, and the travel time between talks. Rooms are edited at /admin/rooms.
 *
 * What stays here, and why:
 * - firebaseConfig: the site needs it to reach the database, so it can't be stored there.
 * - year: names the database path every setting is read from (devfest<year>/settings), so it has
 *   to be known before any of them.
 * - siteName, siteUrl, socialImage, contactEmail: used by the server and the mailer
 *   and in every page's metadata and structured data, and they rarely change.
 * - eventbriteEventId, adConversions: tie the build to a ticketing event and ad campaign, set up
 *   once a year alongside the Firebase project.
 * - venue and parking: set once a year, used in structured data and calendar files on the server.
 *   venueRooms is only the default until rooms are saved at /admin/rooms.
 */
export const environment = {
  year: '2027',
  siteName: 'DevFestMN',
  siteUrl: 'https://2027.devfest.mn',
  socialImage: '/a/images/og-image.jpg',
  contactEmail: 'info@devfest.mn',
  firebaseConfig: {
    apiKey: 'AIzaSyASPL6wWwmDNyxaNvfbsMepyunKN5mXPIw',
    authDomain: 'devfestmn-2027.firebaseapp.com',
    databaseURL: 'https://devfestmn-2027-default-rtdb.firebaseio.com',
    projectId: 'devfestmn-2027',
    storageBucket: 'devfestmn-2027.firebasestorage.app',
    messagingSenderId: '874197089134',
    appId: '1:874197089134:web:5d0491b7060e070bc69f7f',
  },
  /** Empty until the year's Eventbrite event exists; keep ticket sales off until then. */
  eventbriteEventId: '',
  /** The year's sponsor information sheet, e.g. '/a/sponsor-packet-2026.pdf'; hidden while empty. */
  sponsorPacket: '',
  /**
   * Tickets the site sells itself through Stripe, while Site settings says to sell with Stripe
   * (see src/app/shared/ticketing.ts). Prices are in cents, before tax. For an early price, list it
   * first with the last day it applies: { until: '2027-09-30', cents: 3500 }, { cents: 5000 }.
   */
  ticketTypes: [
    {
      id: 'general',
      name: 'General Admission',
      description: 'Every talk and workshop, and lunch.',
      prices: [{ cents: 5000 }],
    },
    {
      id: 'student',
      name: 'Student Admission',
      description: 'For current students. Every talk and workshop, and lunch.',
      prices: [{ cents: 2000 }],
      asksSchool: true,
    },
  ] as TicketType[],
  /**
   * Ad platform conversion tags, fired when a ticket order completes so paid campaigns learn which
   * clicks sold tickets. Leave empty until there's a campaign to measure.
   */
  adConversions: {
    /** Google Ads conversion "send_to" id, e.g. 'AW-123456789/AbC-D_efG-h12_34-567'. */
    googleAds: '',
  },
  venueName: 'University of St. Thomas | Schulze Hall',
  venueAddress: '46 S 11th St, Minneapolis, MN 55403',
  venueMapUrl:
    'https://www.google.com/maps/place/Schulze+Hall/@44.974195,-93.279928,17z/data=!3m1!4b1!4m2!3m1!1s0x52b332944d7d30f9:0x169d5a902717f38e?hl=en',
  parkingName: '11th & Harmon Parking Ramp',
  parkingAddress: '25 S 11th St, Minneapolis, MN 55403',
  /**
   * Default rooms, used until rooms are saved at /admin/rooms (which then take over). In
   * schedule-column order; `directions` shows on the home page and on sessions in that room.
   */
  venueRooms: [
    {
      name: 'Auditorium',
      directions:
        'The main conference hall. From registration on the ground floor, follow the DevFestMN signs.',
    },
    {
      name: 'Schulze 127',
      directions: 'Room 127, down the hallway from the Auditorium. Follow the DevFestMN signs.',
    },
  ],
};
