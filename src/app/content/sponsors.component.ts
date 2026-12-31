import { Component } from '@angular/core';
import { ADirective } from '../a.directive';
import { environment } from '../../environments/environment';
import { eventDateDisplay } from '../shared/event-date';

@Component({
  templateUrl: './sponsor.component.html',
  imports: [ADirective],
})
export class SponsorsComponent {
  environment = environment;
  eventDateDisplay = eventDateDisplay;
  sponsorMailto = `mailto:${environment.contactEmail}?subject=Sponsor%20DevFestMN`;
}
