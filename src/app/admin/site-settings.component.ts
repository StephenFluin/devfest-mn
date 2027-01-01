import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatSlideToggleChange, MatSlideToggleModule } from '@angular/material/slide-toggle';
import { AuthService } from '../realtime-data/auth.service';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { DataService, Settings } from '../shared/data.service';
import { DEFAULT_TRAVEL_MINUTES, MAX_TRAVEL_MINUTES } from '../shared/event-data';
import { environment } from '../../environments/environment';
import { eventDate, eventDateAnnounced, eventDateDisplay } from '../shared/event-date';
import { cfpState } from '../shared/cfp-deadline';
import { ticketsOnSale } from '../shared/tickets-on-sale';
import { showsVenueDetails, venueDetailsDate } from '../shared/venue-details';
import { volunteerSignUpsOpen } from '../shared/volunteer-sign-ups-open';

/** Settings saved as text: dates (YYYY-MM-DD) and links. */
type TextSetting = 'eventDate' | 'cfpOpens' | 'cfpCloses' | 'venueDetailsFrom' | 'surveyLink';

/** The longest link the database rules accept. */
const MAX_LINK_LENGTH = 2048;

/** A web address the database rules accept: http(s), no spaces, not too long. */
const isLink = (value: string) =>
  value.length <= MAX_LINK_LENGTH && /^https?:\/\/[^ ]+$/.test(value);

/**
 * The site-wide settings admins change without a deploy: the event date, the preview banner, the call
 * for speakers, volunteer sign-ups, announcing the schedule, taking down
 * the Sponsor link for the day of the event, ticket sales, the travel time between back-to-back
 * talks, when directions show, and the attendee survey. Also where non-admins land, to be told they aren't one yet.
 */
@Component({
  template: `
    @if (auth.isAdmin()) {
      <div class="page-header">
        <div>
          <h2>Site settings</h2>
          <p class="muted">
            Settings for the public site. Each takes effect for everyone right away, with no deploy,
            and can be changed back.
          </p>
        </div>
      </div>

      @if (error(); as error) {
        <p class="error" role="alert">{{ error }}</p>
      }

      <section class="card setting" aria-labelledby="date-heading">
        <div>
          <h3 id="date-heading">Event date</h3>
          @if (eventDateAnnounced()) {
            <p>
              <strong>{{ eventDateDisplay() }}.</strong> Shown across the site, in calendar files
              and emails, and to search engines. Tickets stop selling at the end of this day.
            </p>
          } @else {
            <p>
              <strong>Not announced yet.</strong> The site says the date is to be announced. Until
              it's set, new sessions are put on {{ eventDate() | date: 'EEEE, MMMM d' }}.
            </p>
          }
          @if (onAnotherDay(); as count) {
            <p class="error">
              {{ count }} {{ count === 1 ? 'session is' : 'sessions are' }} still on another day.
              Changing the date doesn't move them, so set {{ count === 1 ? 'its' : 'their' }} start
              {{ count === 1 ? 'time' : 'times' }} again in
              <a routerLink="/admin/sessions">Session planning</a>.
            </p>
          }
          <p class="muted">
            A day in {{ year }}. The picture shown when the site is shared has the date drawn on it,
            so it needs a developer to redraw it (scripts/og-image.sh).
          </p>
        </div>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Date</mat-label>
          <input
            matInput
            type="date"
            [min]="year + '-01-01'"
            [max]="year + '-12-31'"
            [value]="ds.settings().eventDate ?? ''"
            (change)="setText('eventDate', $event)"
          />
        </mat-form-field>
      </section>

      <section class="card setting" aria-labelledby="preview-heading">
        <div>
          <h3 id="preview-heading">Preview banner</h3>
          @if (ds.showPreviewBanner()) {
            <p>
              <strong>Showing.</strong> A banner at the top of every page says this is a preview of
              the DevFestMN {{ year }} site and details may change.
            </p>
          } @else {
            <p><strong>Off.</strong> Pages have no preview banner.</p>
          }
          <p class="muted">Switch it off when the {{ year }} site is ready to announce.</p>
        </div>
        <mat-slide-toggle
          [checked]="ds.showPreviewBanner()"
          (change)="set('showPreviewBanner', $event, ds.showPreviewBanner)"
        >
          Show the preview banner
        </mat-slide-toggle>
      </section>

      <section class="card setting" aria-labelledby="cfp-heading">
        <div>
          <h3 id="cfp-heading">Call for speakers</h3>
          @switch (cfp()) {
            @case ('open') {
              <p>
                <strong>Open until {{ ds.cfpCloses() | date: 'MMMM d' }}.</strong> The site links to
                the call for speakers and counts down the days left. Submissions close at 11:59pm
                Central on the close date, and the links go away by themselves.
              </p>
            }
            @case ('closed') {
              <p>
                <strong>Closed on {{ ds.cfpCloses() | date: 'MMMM d' }}.</strong> The home page says
                the call for speakers is closed.
              </p>
            }
            @default {
              <p>
                <strong>Not announced yet.</strong> The site says the call for speakers is coming
                soon. Set a close date to open it.
              </p>
            }
          }
          <p class="muted">
            The open date is shown on the <a routerLink="/speaker-cfp">call for speakers page</a>.
            People submit sessions on this site, and they show up in
            <a routerLink="/admin/proposals">Proposals</a>. Clear the close date for a new year
            until its call for speakers is announced.
          </p>
        </div>
        <div class="fields">
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Opens</mat-label>
            <input
              matInput
              type="date"
              [value]="ds.cfpOpens() ?? ''"
              (change)="setText('cfpOpens', $event)"
            />
          </mat-form-field>
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Closes</mat-label>
            <input
              matInput
              type="date"
              [value]="ds.cfpCloses() ?? ''"
              (change)="setText('cfpCloses', $event)"
            />
          </mat-form-field>
        </div>
      </section>

      <section class="card setting" aria-labelledby="schedule-heading">
        <div>
          <h3 id="schedule-heading">Schedule</h3>
          @if (ds.showSchedule()) {
            <p>
              <strong>Announced.</strong> The site links to the schedule, and session pages,
              calendar files, and search engines get each session's time and room.
            </p>
          } @else {
            <p>
              <strong>Not announced yet.</strong> The site has no Schedule link, and session pages
              leave out times and rooms. Anyone who knows the address can still open
              <a routerLink="/schedule">/schedule</a>, which shows every published session that has
              a time.
            </p>
          }
          <p class="muted">
            @if (unplaced(); as count) {
              {{ count }} of {{ ds.publishedSchedule().length }} published sessions
              {{ count === 1 ? 'has' : 'have' }} no time or room yet, so
              {{ count === 1 ? "it isn't" : "they aren't" }} on the schedule.
              <a routerLink="/admin/sessions">Session planning</a> lists what each needs.
            } @else {
              All {{ ds.publishedSchedule().length }} published sessions have a time and room.
            }
          </p>
        </div>
        <mat-slide-toggle
          [checked]="ds.showSchedule()"
          (change)="set('showSchedule', $event, ds.showSchedule)"
        >
          Show the schedule
        </mat-slide-toggle>
      </section>

      <section class="card setting" aria-labelledby="sponsor-heading">
        <div>
          <h3 id="sponsor-heading">Sponsor link</h3>
          @if (ds.showSponsor()) {
            <p>
              <strong>Inviting sponsors.</strong> The menu has a Sponsor link, and the home page
              says sponsorships are still available.
            </p>
          } @else {
            <p>
              <strong>Not inviting sponsors.</strong> The Sponsor link and the home page's calls to
              sponsor are gone.
            </p>
          }
          <p class="muted">
            Switch this off once it's too late to sponsor, such as the day of the event. Sponsors'
            logos stay on the home page either way, and
            <a routerLink="/sponsors">/sponsors</a> still opens for anyone who has the address.
          </p>
        </div>
        <mat-slide-toggle
          [checked]="ds.showSponsor()"
          (change)="set('showSponsor', $event, ds.showSponsor)"
        >
          Show the Sponsor link
        </mat-slide-toggle>
      </section>

      <section class="card setting" aria-labelledby="tickets-heading">
        <div>
          <h3 id="tickets-heading">Tickets</h3>
          @if (!ds.showRegister()) {
            <p>
              <strong>Not selling tickets.</strong> The Tickets link, the home page's ticket buttons
              and checkout, and the speaker pages' ticket links are gone.
            </p>
          } @else if (ticketsOnSale()) {
            <p>
              <strong>Selling tickets.</strong> The menu has a Tickets link, the home page has
              ticket buttons and Eventbrite checkout, and speaker pages link to tickets.
            </p>
          } @else {
            <p>
              <strong>The event is over.</strong> Tickets stopped selling by themselves after the
              event day, whatever this switch says.
            </p>
          }
          <p class="muted">
            Tickets stop by themselves at the end of the event day. Switch this off to stop selling
            them sooner. Search engines stop being told tickets are available, and
            <a routerLink="/tickets">/tickets</a> still opens for anyone who has the address.
          </p>
        </div>
        <mat-slide-toggle
          [checked]="ds.showRegister()"
          (change)="set('showRegister', $event, ds.showRegister)"
        >
          Sell tickets
        </mat-slide-toggle>
      </section>

      <section class="card setting" aria-labelledby="volunteer-heading">
        <div>
          <h3 id="volunteer-heading">Volunteer sign-ups</h3>
          @if (!ds.volunteerSignUpsSwitch()) {
            <p>
              <strong>Closed.</strong> <a routerLink="/volunteer">/volunteer</a> says sign-ups
              aren't open yet, and the site doesn't link to it.
            </p>
          } @else if (volunteerSignUpsOpen()) {
            <p>
              <strong>Open.</strong> The home page, ticket page and call for speakers link to
              <a routerLink="/volunteer">/volunteer</a>, where anyone signed in with Google can take
              a shift.
            </p>
          } @else {
            <p>
              <strong>The event is over.</strong> Sign-ups closed by themselves after the event day,
              whatever this switch says.
            </p>
          }
          <p class="muted">
            Add the roles and shifts on <a routerLink="/admin/volunteers">Volunteers</a> first. Each
            shift stops taking sign-ups when it starts, and volunteers can cancel until then.
          </p>
        </div>
        <mat-slide-toggle
          [checked]="ds.volunteerSignUpsSwitch()"
          (change)="set('volunteerSignUpsOpen', $event, ds.volunteerSignUpsSwitch)"
        >
          Open volunteer sign-ups
        </mat-slide-toggle>
      </section>

      <section class="card setting" aria-labelledby="provider-heading">
        <div>
          <h3 id="provider-heading">Sell tickets with</h3>
          @if (ds.sellsWithStripe()) {
            <p>
              <strong>The site's own checkout, paid through Stripe.</strong> Buyers pick tickets on
              the site, pay on Stripe's page, and get their tickets by email from the site. Orders
              land in the burndown and Campaigns by themselves.
            </p>
          } @else {
            <p>
              <strong>Eventbrite.</strong> The site shows Eventbrite's checkout, and Eventbrite
              sends the tickets.
            </p>
          }
          <p class="muted">
            Switch to Stripe only once the server has its Stripe keys and a test order has gone
            through (see "Selling tickets with Stripe" in the README). Until then checkout answers
            that ticket sales are not set up.
          </p>
        </div>
        <mat-slide-toggle [checked]="ds.sellsWithStripe()" (change)="setProvider($event)">
          Use Stripe
        </mat-slide-toggle>
      </section>

      <section class="card setting" aria-labelledby="travel-heading">
        <div>
          <h3 id="travel-heading">Travel time</h3>
          <p>
            @if (ds.travelMinutes(); as minutes) {
              <strong>{{ minutes }} {{ minutes === 1 ? 'minute' : 'minutes' }}.</strong> A talk that
              runs right up to another talk, in any room, shows ending {{ minutes }}
              {{ minutes === 1 ? 'minute' : 'minutes' }} before it, so attendees have time to get
              there.
            } @else {
              <strong>None.</strong> Back-to-back talks show ending just as the next one starts.
            }
          </p>
          <p class="muted">
            Used on session pages, calendar files, and the data for search engines. Breaks like
            registration and lunch keep their times, and a talk that runs into a break isn't
            shortened. Up to {{ maxTravelMinutes }} minutes; {{ defaultTravelMinutes }} until it's
            set.
          </p>
        </div>
        <mat-form-field class="minutes" subscriptSizing="dynamic">
          <mat-label>Minutes between talks</mat-label>
          <input
            matInput
            type="number"
            min="0"
            [max]="maxTravelMinutes"
            step="1"
            [value]="ds.travelMinutes()"
            (change)="setTravelMinutes($event)"
          />
        </mat-form-field>
      </section>

      <section class="card setting" aria-labelledby="venue-heading">
        <div>
          <h3 id="venue-heading">Directions and venue details</h3>
          @if (showsVenueDetails()) {
            <p>
              <strong>Showing since {{ venueDetailsDate() | date: 'EEEE, MMMM d' }}.</strong> The
              home page has the map, parking, and how to find the rooms.
            </p>
          } @else {
            <p>
              <strong>Hidden until {{ venueDetailsDate() | date: 'EEEE, MMMM d' }}.</strong> Then
              the home page adds the map, parking, and how to find the rooms.
            </p>
          }
          <p class="muted">
            @if (ds.settings().venueDetailsFrom) {
              Clear the date to go back to the Monday of the event's week.
            } @else {
              That's the Monday of the event's week. Pick a date to show them sooner or later.
            }
            The venue's name, with a link to its map, is at the top of the home page either way.
          </p>
        </div>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Show from</mat-label>
          <input
            matInput
            type="date"
            [max]="eventDate()"
            [value]="ds.settings().venueDetailsFrom ?? ''"
            (change)="setText('venueDetailsFrom', $event)"
          />
        </mat-form-field>
      </section>

      <section class="card setting" aria-labelledby="survey-heading">
        <div>
          <h3 id="survey-heading">Attendee survey</h3>
          @if (ds.surveyLink()) {
            <p>
              <strong>Linked.</strong> On the day of the event, the home page asks attendees to fill
              out the survey.
            </p>
          } @else {
            <p><strong>No survey.</strong> The home page's day-of details leave out the survey.</p>
          }
        </div>
        <mat-form-field class="link" subscriptSizing="dynamic">
          <mat-label>Survey</mat-label>
          <input
            matInput
            type="url"
            placeholder="https://forms.gle/…"
            [value]="ds.surveyLink() ?? ''"
            (change)="setText('surveyLink', $event)"
          />
        </mat-form-field>
      </section>
    } @else {
      <section class="card">
        <h2>You're not an admin yet</h2>
        <p class="muted">
          Ask an organizer to add <strong>{{ auth.email() }}</strong> on the Admins page, then
          reload this page.
        </p>
      </section>
    }
  `,
  styles: `
    .setting {
      display: flex;
      flex-wrap: wrap;
      gap: 16px 32px;
      align-items: center;
      justify-content: space-between;
    }
    .setting > div {
      flex: 1 1 420px;
    }
    .setting > div.fields {
      flex: 0 1 360px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .minutes {
      width: 200px;
    }
    .link {
      width: 360px;
      max-width: 100%;
    }
    .setting p:last-child {
      margin-bottom: 0;
    }
  `,
  imports: [DatePipe, RouterLink, MatSlideToggleModule, MatFormFieldModule, MatInputModule],
})
export class SiteSettingsComponent {
  auth = inject(AuthService);
  ds = inject(DataService);
  ticketsOnSale = ticketsOnSale();
  volunteerSignUpsOpen = volunteerSignUpsOpen();
  showsVenueDetails = showsVenueDetails();
  venueDetailsDate = computed(() => venueDetailsDate(this.ds.settings()));
  readonly year = environment.year;
  readonly eventDate = eventDate;
  readonly eventDateAnnounced = eventDateAnnounced;
  readonly eventDateDisplay = eventDateDisplay;

  /** Sessions with a start time on a day other than the event date, left behind when it changed. */
  onAnotherDay = computed(
    () =>
      this.ds
        .schedule()
        .filter((session) => session.startTime && !session.startTime.startsWith(eventDate()))
        .length,
  );

  /** Published sessions the schedule can't place yet: no start time, or no room unless it's for everyone. */
  unplaced = computed(
    () =>
      this.ds
        .publishedSchedule()
        .filter((session) => !session.startTime || (!session.room && session.track !== 'all'))
        .length,
  );

  cfp = cfpState();

  error = signal('');

  defaultTravelMinutes = DEFAULT_TRAVEL_MINUTES;
  maxTravelMinutes = MAX_TRAVEL_MINUTES;

  /** Saves a switch for everyone right away; `saved` is what the site has now. */
  async set(
    key:
      | 'showPreviewBanner'
      | 'showSchedule'
      | 'showSponsor'
      | 'showRegister'
      | 'volunteerSignUpsOpen',
    change: MatSlideToggleChange,
    saved: () => boolean,
  ) {
    // Back to what's saved, since the switch has already moved.
    await this.save(key, change.checked, () => (change.source.checked = saved()));
  }

  /** Switches who takes ticket orders, for everyone, right away. */
  async setProvider(change: MatSlideToggleChange) {
    await this.save(
      'ticketProvider',
      change.checked ? 'stripe' : 'eventbrite',
      () => (change.source.checked = this.ds.sellsWithStripe()),
    );
  }

  /** Saves the travel time once the field is left, if it's a whole number of minutes in range. */
  async setTravelMinutes(event: Event) {
    const input = event.target as HTMLInputElement;
    const minutes = input.valueAsNumber;
    const restore = () => (input.value = String(this.ds.travelMinutes()));
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > MAX_TRAVEL_MINUTES) {
      this.error.set(
        `Travel time must be a whole number of minutes from 0 to ${MAX_TRAVEL_MINUTES}.`,
      );
      restore();
      return;
    }
    if (minutes === this.ds.travelMinutes()) return;
    await this.save('travelMinutes', minutes, restore);
  }

  /**
   * Saves a date or link once the field is left, or clears the setting when the field is emptied.
   * Links must be web addresses; date fields only ever hold YYYY-MM-DD or nothing.
   */
  async setText(key: TextSetting, event: Event) {
    const input = event.target as HTMLInputElement;
    const value = input.value.trim();
    const saved = this.ds.settings()[key];
    const restore = () => (input.value = saved ?? '');
    if (value && input.type === 'url' && !isLink(value)) {
      this.error.set(
        `Links must start with https:// (or http://), with no spaces, up to ${MAX_LINK_LENGTH} characters.`,
      );
      restore();
      return;
    }
    // Typing a date can go outside the field's min and max, which only limit the picker.
    if (value && key === 'eventDate' && !value.startsWith(`${environment.year}-`)) {
      this.error.set(`The event date has to be in ${environment.year}.`);
      restore();
      return;
    }
    if (key === 'venueDetailsFrom' && value > eventDate()) {
      this.error.set('Directions have to show by the event date, so attendees can find the venue.');
      restore();
      return;
    }
    if (value === (saved ?? '')) return;
    await this.save(key, value || null, restore);
  }

  /** Saves a setting for everyone right away, calling `undo` to show what's saved if it fails. */
  private async save<K extends keyof Settings>(
    key: K,
    value: Settings[K] | null,
    undo: () => void,
  ) {
    this.error.set('');
    try {
      await this.ds.setSetting(key, value);
    } catch (error) {
      console.error(`Error saving the ${key} setting`, error);
      undo();
      this.error.set(
        `Couldn't save: ${error.message ?? error}. If this setting is new, deploy the database rules (see the README).`,
      );
    }
  }
}
