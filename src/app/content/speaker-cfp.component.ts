import { Component, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ADirective } from '../a.directive';
import { environment } from '../../environments/environment';
import { cfpCountdown, cfpState } from '../shared/cfp-deadline';
import { DataService } from '../shared/data.service';
import { trackCfpClick } from '../analytics.util';
import { volunteerSignUpsOpen } from '../shared/volunteer-sign-ups-open';

@Component({
  selector: 'app-speaker-cfp',
  templateUrl: './speaker-cfp.component.html',
  imports: [ADirective, DatePipe, RouterLink],
})
export class SpeakerCfpComponent {
  environment = environment;
  ds = inject(DataService);
  countdown = cfpCountdown();
  cfp = cfpState();
  volunteerSignUpsOpen = volunteerSignUpsOpen();
  trackCfpClick = trackCfpClick;
}
