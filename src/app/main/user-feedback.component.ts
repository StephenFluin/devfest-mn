import { Component, computed, signal, inject, input } from '@angular/core';
import { ref, set } from 'firebase/database';
import { DATABASE, objectResource } from '../realtime-data/firebase';
import { DataService, Session, Feedback } from '../shared/data.service';

import { AuthService } from '../realtime-data/auth.service';
import { MatButtonModule } from '@angular/material/button';
import { StarBarComponent } from './star-bar.component';
import { environment } from '../../environments/environment';
import { reviewsOpen } from '../shared/session-feedback';
import { tickingClock } from '../shared/server-clock';

@Component({
  selector: 'app-user-feedback',
  templateUrl: 'user-feedback.component.html',
  styles: `
    label,
    textarea {
      display: block;
    }
    textarea {
      box-sizing: border-box;
      width: 100%;
      max-width: 480px;
      margin: 4px 0 8px;
      font: inherit;
    }
    :host-context(.feedback) textarea {
      max-width: none;
    }
  `,
  imports: [StarBarComponent, MatButtonModule],
})
export class UserFeedbackComponent {
  db = inject(DATABASE);
  ds = inject(DataService);
  auth = inject(AuthService);

  readonly session = input<Session>(undefined);

  private now = tickingClock();
  /** Reviews open by themselves when the session starts. */
  open = computed(() => reviewsOpen(this.session(), this.now()));

  saved = signal(false);
  /** Why the last save failed, shown until one works. */
  error = signal('');
  saveButtonText = computed(() => (this.saved() ? 'Saved!' : 'Save'));
  saveButtonDisabled = computed(() => this.saved());

  editableFeedbackPath = computed(() => {
    const uid = this.auth.uid();
    const key = this.session()?.$key;
    return uid && key ? `/devfest${environment.year}/feedback/${uid}/${key}/` : null;
  });

  feedback = objectResource<Feedback>(
    () => (this.editableFeedbackPath() ? ref(this.db, this.editableFeedbackPath()) : undefined),
    { initialValue: {} as Feedback },
  );

  saveSpeaker(val) {
    this.saveWithData({ ...this.feedback(), speaker: val });
  }
  saveContent(val) {
    this.saveWithData({ ...this.feedback(), content: val });
  }
  saveRecommendation(val) {
    this.saveWithData({ ...this.feedback(), recommendation: val });
  }
  saveComment(val) {
    this.saveWithData({ ...this.feedback(), comment: val });
  }

  async saveWithData(feedbackData: Feedback) {
    const path = this.editableFeedbackPath();
    if (!path) return;
    const dataToSave = { ...feedbackData };
    delete dataToSave.$key;
    try {
      await set(ref(this.db, path), dataToSave);
      this.error.set('');
      this.saved.set(true);
      setTimeout(() => this.saved.set(false), 2000);
    } catch (error) {
      console.error('Error saving session feedback', error);
      this.error.set("Sorry, that didn't save. Check your connection and try again.");
    }
  }
}
