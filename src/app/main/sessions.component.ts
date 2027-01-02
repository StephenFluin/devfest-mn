import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { DataService } from '../shared/data.service';
import { slugify } from '../shared/slug';

/** Every published session, the same for everyone; admins manage them at /admin/sessions. */
@Component({
  templateUrl: './sessions.component.html',
  imports: [RouterLink],
})
export class SessionsComponent {
  ds = inject(DataService);
  slugify = slugify;
  sessions = this.ds.publishedSchedule;
}
