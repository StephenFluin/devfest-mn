import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatSlideToggleChange, MatSlideToggleModule } from '@angular/material/slide-toggle';
import { AuthService } from '../realtime-data/auth.service';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { DataService, Settings } from '../shared/data.service';
import { DEFAULT_TRAVEL_MINUTES, MAX_TRAVEL_MINUTES } from '../shared/event-data';
import { ticketsOnSale } from '../shared/tickets-on-sale';
import { volunteerSignUpsOpen } from '../shared/volunteer-sign-ups-open';

/**
 * The site-wide settings admins change without a deploy: announcing the schedule, taking down
 * the Sponsor link for the day of the event, ticket sales, volunteer sign-ups, and the travel time
 * between back-to-back talks. Also where non-admins land, to be told they aren't one yet.
 */
@Component({
  template: `
    @if (auth.isAdmin()) {
      <div class="page-header">
        <div>
          <h2>Site settings</h2>
          <p class="muted">
            Switches for the public site. Each takes effect for everyone right away, with no deploy,
            and can be switched back.
          </p>
        </div>
      </div>

      @if (error(); as error) {
        <p class="error" role="alert">{{ error }}</p>
      }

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
              <strong>Closed.</strong> The site has no Volunteer link, and
              <a routerLink="/volunteer">/volunteer</a> says sign-ups aren't open yet.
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
    .minutes {
      width: 200px;
    }
    .setting p:last-child {
      margin-bottom: 0;
    }
  `,
  imports: [RouterLink, MatSlideToggleModule, MatFormFieldModule, MatInputModule],
})
export class SiteSettingsComponent {
  auth = inject(AuthService);
  ds = inject(DataService);
  ticketsOnSale = ticketsOnSale();
  volunteerSignUpsOpen = volunteerSignUpsOpen();

  /** Published sessions the schedule can't place yet: no start time, or no room unless it's for everyone. */
  unplaced = computed(
    () =>
      this.ds
        .publishedSchedule()
        .filter((session) => !session.startTime || (!session.room && session.track !== 'all'))
        .length,
  );

  error = signal('');

  defaultTravelMinutes = DEFAULT_TRAVEL_MINUTES;
  maxTravelMinutes = MAX_TRAVEL_MINUTES;

  /** Saves a switch for everyone right away; `saved` is what the site has now. */
  async set(
    key: 'showSchedule' | 'showSponsor' | 'showRegister' | 'volunteerSignUpsOpen',
    change: MatSlideToggleChange,
    saved: () => boolean,
  ) {
    // Back to what's saved, since the switch has already moved.
    await this.save(key, change.checked, () => (change.source.checked = saved()));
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

  /** Saves a setting for everyone right away, calling `undo` to show what's saved if it fails. */
  private async save<K extends keyof Settings>(key: K, value: Settings[K], undo: () => void) {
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
