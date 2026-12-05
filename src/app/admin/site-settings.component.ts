import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatSlideToggleChange, MatSlideToggleModule } from '@angular/material/slide-toggle';
import { AuthService } from '../realtime-data/auth.service';
import { DataService, Settings } from '../shared/data.service';

/**
 * The site-wide switches admins flip without a deploy: announcing the schedule, and getting the
 * site ready for the day of the event. Also where non-admins land, to be told they aren't one yet.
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

      <section class="card setting" aria-labelledby="feedback-heading">
        <div>
          <h3 id="feedback-heading">Session reviews</h3>
          @if (ds.showFeedback()) {
            <p>
              <strong>Open.</strong> Signed-in attendees can rate each session and leave a comment
              on its page.
            </p>
          } @else {
            <p>
              <strong>Closed.</strong> Session pages don't ask for ratings. Reviews already left are
              kept.
            </p>
          }
          <p class="muted">
            Switch this on the morning of the event. Read what comes in under
            <a routerLink="/admin/reports">Feedback</a> and
            <a routerLink="/admin/session-report">Session scores</a>.
          </p>
        </div>
        <mat-slide-toggle
          [checked]="ds.showFeedback()"
          (change)="set('showFeedback', $event, ds.showFeedback)"
        >
          Open session reviews
        </mat-slide-toggle>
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
    .setting p:last-child {
      margin-bottom: 0;
    }
  `,
  imports: [RouterLink, MatSlideToggleModule],
})
export class SiteSettingsComponent {
  auth = inject(AuthService);
  ds = inject(DataService);

  /** Published sessions the schedule can't place yet: no start time, or no room unless it's for everyone. */
  unplaced = computed(
    () =>
      this.ds
        .publishedSchedule()
        .filter((session) => !session.startTime || (!session.room && session.track !== 'all'))
        .length,
  );

  error = signal('');

  /** Saves a switch for everyone right away; `saved` is what the site has now. */
  async set(key: keyof Settings, change: MatSlideToggleChange, saved: () => boolean) {
    this.error.set('');
    try {
      await this.ds.setSetting(key, change.checked);
    } catch (error) {
      console.error(`Error saving the ${key} setting`, error);
      // Back to what's saved, since the switch has already moved.
      change.source.checked = saved();
      this.error.set(
        `Couldn't save: ${error.message ?? error}. If this switch is new, deploy the database rules (see the README).`,
      );
    }
  }
}
