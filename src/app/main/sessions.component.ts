import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { DataService } from '../shared/data.service';
import { slugify } from '../shared/slug';
import { AuthService } from '../realtime-data/auth.service';

@Component({
  templateUrl: './sessions.component.html',
  imports: [RouterLink],
})
export class SessionsComponent {
  ds = inject(DataService);
  auth = inject(AuthService);
  slugify = slugify;

  /** Admins also see unpublished sessions, such as new speakers' sessions without a time yet. */
  sessions = computed(() =>
    this.auth.isAdmin() ? this.ds.schedule() : this.ds.publishedSchedule(),
  );

  showTimes = computed(() => this.ds.showSchedule() || this.auth.isAdmin());
}
