import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { PublishingService } from './publishing.service';

/** Says what was just published, with Undo, or why it couldn't be. */
@Component({
  selector: 'app-publish-status',
  template: `
    <div role="status">
      @if (publishing.error(); as error) {
        <p class="error">{{ error }}</p>
      } @else if (publishing.last(); as last) {
        <p class="notice">
          Published {{ last.name }}.
          <button mat-button type="button" (click)="publishing.undo()">Undo</button>
        </p>
      }
    </div>
  `,
  imports: [MatButtonModule],
})
export class PublishStatusComponent {
  publishing = inject(PublishingService);
}
