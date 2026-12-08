import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-speaker-management',
  template: `
    <div class="management" aria-labelledby="management-title">
      <div class="heading">
        <div>
          <h2 id="management-title">Manage speakers</h2>
          <p aria-live="polite">{{ visible() }} of {{ total() }} speakers</p>
        </div>
        <div class="actions">
          <button type="button" class="add" (click)="addSpeaker.emit()">Add speaker</button>
          <button
            type="button"
            [attr.aria-expanded]="inviteOpen()"
            aria-controls="invite-speaker-form"
            (click)="toggleInvite.emit()"
          >
            Invite speaker
          </button>
        </div>
      </div>
      <div class="controls">
        <div class="filters" role="group" aria-label="Filter speakers by publication">
          <button
            type="button"
            [attr.aria-pressed]="publication() === 'all'"
            (click)="publicationChange.emit('all')"
          >
            All <span>{{ total() }}</span>
          </button>
          <button
            type="button"
            [attr.aria-pressed]="publication() === 'published'"
            (click)="publicationChange.emit('published')"
          >
            Published <span>{{ published() }}</span>
          </button>
          <button
            type="button"
            [attr.aria-pressed]="publication() === 'unpublished'"
            (click)="publicationChange.emit('unpublished')"
          >
            Unpublished <span>{{ total() - published() }}</span>
          </button>
        </div>
        <a class="planning" routerLink="/admin/speakers">
          Speaker planning: checklists, links and what's left
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg>
        </a>
      </div>
    </div>
  `,
  styleUrl: './speaker-management.component.css',
  imports: [RouterLink],
})
export class SpeakerManagementComponent {
  total = input.required<number>();
  published = input.required<number>();
  visible = input.required<number>();
  publication = input.required<'all' | 'published' | 'unpublished'>();
  inviteOpen = input(false);
  publicationChange = output<'all' | 'published' | 'unpublished'>();
  addSpeaker = output<void>();
  toggleInvite = output<void>();
}
