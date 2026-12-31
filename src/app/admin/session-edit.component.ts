import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { set } from 'firebase/database';
import { getDownloadURL, getStorage, ref as storageRef, uploadBytes } from 'firebase/storage';
import { DataService, Session, spansSchedule } from '../shared/data.service';
import { FIREBASE_APP, objectResource } from '../realtime-data/firebase';
import { EditHistoryComponent } from './edit-history.component';
import { SpeakerSelectorComponent } from './speaker-selector.component';
import { MatButtonModule } from '@angular/material/button';
import { MatOptionModule } from '@angular/material/core';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { FormsModule } from '@angular/forms';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { TextFieldModule } from '@angular/cdk/text-field';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { KeyValuePipe, Location } from '@angular/common';
import { GetSpeakerPipe } from '../shared/get-speaker.pipe';
import { environment } from '../../environments/environment';
import { eventUtcOffset } from '../shared/event-data';
import { TRACKS } from '../shared/tracks';
import {
  formChanged,
  mergeDraft,
  UnsavedChangesForm,
  warnOnPageUnload,
} from '../shared/unsaved-changes';
import { SESSION_PLANNING_PATH } from './session-planning.component';
import { MAX_SLIDES_URL, SLIDE_FILE_TYPES, slidesFileType, slidesUrl } from '../shared/slides';
import { uniquePhotoName } from './sffb/photo-upload';
import { eventDate, eventDateDisplay } from '../shared/event-date';

@Component({
  templateUrl: './session-edit.component.html',
  styles: `
    .room-choice {
      margin: 8px 0 0;
    }
    .room-choice p {
      margin-bottom: 8px;
    }
    .chips {
      margin-bottom: 16px;
    }
    /* The speaker's picture and name, linking to their edit page. */
    .speaker-link {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      color: inherit;
      text-decoration: none;
    }
    .speaker-link:hover {
      text-decoration: underline;
    }
    /* A file input dressed as a stroked button, like the photo uploader's. */
    .upload {
      position: relative;
      display: inline-flex;
      align-items: center;
      height: 40px;
      padding: 0 24px;
      border-radius: 999px;
      border: 1px solid var(--mat-sys-outline);
      color: var(--mat-sys-primary);
      font: var(--mat-sys-label-large);
      cursor: pointer;
    }
    .upload:hover {
      background: color-mix(in srgb, var(--mat-sys-primary) 8%, transparent);
    }
    .upload.busy {
      opacity: 0.6;
      cursor: progress;
    }
    .upload input {
      position: absolute;
      inset: 0;
      opacity: 0;
      cursor: pointer;
    }
    .upload:has(input:focus-visible) {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
  `,
  imports: [
    MatFormFieldModule,
    MatInputModule,
    FormsModule,
    MatAutocompleteModule,
    MatOptionModule,
    MatButtonModule,
    SpeakerSelectorComponent,
    KeyValuePipe,
    GetSpeakerPipe,
    RouterLink,
    MatSelectModule,
    TextFieldModule,
    MatCheckboxModule,
    EditHistoryComponent,
  ],
})
export class SessionEditComponent implements UnsavedChangesForm {
  ds = inject(DataService);
  route = inject(ActivatedRoute);
  router = inject(Router);

  private params = toSignal(this.route.paramMap, { requireSync: true });

  /** Where Back, Cancel, save and delete go: session planning if opened from there, else the schedule. */
  readonly back =
    (inject(Location).getState() as { returnTo?: string } | null)?.returnTo ===
    SESSION_PLANNING_PATH
      ? { path: SESSION_PLANNING_PATH, label: 'Back to session planning' }
      : { path: '/schedule', label: 'Back to schedule' };

  /** Kept at adminNotes/<session> rather than on the public session, so only admins can read it. */
  private adminNotes = objectResource<string>(
    () => {
      const id = this.params().get('id');
      return id === 'new' ? undefined : this.ds.ref(`adminNotes/${id}`);
    },
    { initialValue: '' },
  );

  private original = computed<Session | undefined>(() => {
    const params = this.params();
    if (params.get('id') === 'new') {
      // Every new session starts unpublished, so it can be filled in before the public sees it.
      return {
        startTime: params.get('time') ?? undefined,
        room: params.get('room') ?? undefined,
        published: false,
      };
    }
    const item = this.ds.schedule().find((item) => item.$key === params.get('id'));
    return item && { ...item, adminNotes: this.adminNotes() };
  });

  /**
   * Working copy for the form. Preserves unsaved edits when live RTDB updates arrive (e.g.,
   * adding/removing speakers, async adminNotes loading, or another organizer editing), while
   * picking up live changes on untouched fields.
   */
  sessionData = linkedSignal<Session | undefined, Session | undefined>({
    source: this.original,
    computation: (next, previous) => mergeDraft(previous?.source, previous?.value, next),
  });

  /** Set once saved or deleted, when leaving the page no longer loses anything. */
  private finished = false;

  constructor() {
    warnOnPageUnload(this);
  }

  hasUnsavedChanges() {
    return !this.finished && formChanged(this.original(), this.sessionData());
  }

  environment = environment;
  eventDateDisplay = eventDateDisplay;

  /** Older sessions saved their length as text ("2"). */
  sameNumber = (a: unknown, b: unknown) => Number(a || 1) === Number(b || 1);

  /**
   * Suggestions for a session's track, its topic: this year's four, plus the two that span every
   * room. Each has a color on the schedule (styles.scss); another name works but shows in gray.
   */
  readonly tracks = TRACKS.map((track) => track.name);

  /**
   * A room in the list at /admin/rooms is a schedule column. A session that spans the schedule
   * (Registration in the Foyer, say) can be in any place; others in an unlisted room get a column.
   */
  isKnownRoom(name: string) {
    return this.ds.rooms().some((room) => room.name === name.trim());
  }

  spans = spansSchedule;

  /** The listed rooms and other places sessions use, matching what's typed. */
  roomSuggestions(typed?: string | null) {
    const names = [
      ...this.ds.rooms().map((room) => room.name),
      ...this.ds
        .schedule()
        .map((session) => session.room)
        .filter(Boolean)
        .sort(),
    ];
    const query = (typed ?? '').trim().toLowerCase();
    return [...new Set(names)].filter((name) => name.toLowerCase().includes(query));
  }

  /** Tidies a typed room, and uses a listed room's exact name when it differs only in case. */
  matchRoom(session: Session) {
    const typed = session.room?.trim();
    const listed = this.roomSuggestions().find(
      (name) => name.toLowerCase() === typed?.toLowerCase(),
    );
    session.room = listed ?? (typed || undefined);
  }

  creatingRoom = signal(false);
  roomError = signal('');

  /** Adds the session's room to the event's rooms, making it a schedule column. */
  async addToRooms(session: Session) {
    const name = session.room?.trim();
    if (!name || this.creatingRoom()) return;
    this.creatingRoom.set(true);
    this.roomError.set('');
    try {
      session.room = await this.ds.addRoom(name);
    } catch (error) {
      console.error('Error adding room', error);
      this.roomError.set(`Couldn't add the room: ${error.message ?? error}`);
    } finally {
      this.creatingRoom.set(false);
    }
  }

  /** The wall-clock time of a stored start time, e.g. "13:40". */
  timeOf(startTime?: string) {
    return startTime?.slice(11, 16) ?? '';
  }

  /** Sessions are always on the event date, stored as e.g. 2026-12-05T13:40-06:00. */
  setTime(session: Session, time: string) {
    session.startTime = time ? `${eventDate()}T${time}${eventUtcOffset()}` : undefined;
  }

  readonly maxSlidesUrl = MAX_SLIDES_URL;
  readonly slideFileTypes = Object.keys(SLIDE_FILE_TYPES)
    .map((extension) => `.${extension}`)
    .join(',');
  private storage = getStorage(inject(FIREBASE_APP));
  uploadingSlides = signal(false);
  slidesError = signal('');

  /**
   * Uploads a slides file to devfest<year>/slides/<session>/ in Storage (storage.rules lets admins
   * with the admin claim do this) and puts its download URL in the slides link, for the next save.
   */
  async uploadSlides(session: Session, inputBox: HTMLInputElement) {
    const file = inputBox.files?.[0];
    if (!file || !session.$key || this.uploadingSlides()) return;
    const type = slidesFileType(file);
    if ('error' in type) {
      this.slidesError.set(type.error);
      inputBox.value = '';
      return;
    }
    this.uploadingSlides.set(true);
    this.slidesError.set('');
    try {
      const path = `devfest${environment.year}/slides/${session.$key}/${uniquePhotoName(file.name)}`;
      const uploaded = await uploadBytes(storageRef(this.storage, path), file, {
        contentType: type.contentType,
        cacheControl: 'max-age=604800',
      });
      session.slidesUrl = await getDownloadURL(uploaded.ref);
    } catch (err) {
      console.error('Unable to upload slides', err);
      this.slidesError.set(
        err?.code === 'storage/unauthorized'
          ? 'Uploading slides needs the Firebase Storage admin claim. You can paste a link instead.'
          : `Couldn't upload ${file.name}.`,
      );
    } finally {
      this.uploadingSlides.set(false);
      inputBox.value = '';
    }
  }

  saving = signal(false);
  deleting = signal(false);
  saveError = signal('');
  busy = computed(() => this.saving() || this.deleting());

  async save(session: Session, event?: Event) {
    if (event) {
      event.preventDefault();
    }
    if (this.busy()) return;
    this.saving.set(true);
    this.saveError.set('');
    const slides = slidesUrl(session.slidesUrl);
    if ('error' in slides) {
      this.saveError.set(slides.error);
      this.saving.set(false);
      return;
    }
    session.slidesUrl = slides.url ?? undefined;
    try {
      this.setTime(session, this.timeOf(session.startTime));
      // null also clears notes saved on the public session before they moved.
      const { adminNotes, ...publicSession } = session;
      const saved = this.ds.save('schedule', { ...publicSession, adminNotes: null });
      const key = session.$key ?? saved.key;
      await Promise.all([saved, set(this.ds.ref(`adminNotes/${key}`), adminNotes || null)]);
      this.finished = true;
      await this.router.navigateByUrl(this.back.path);
    } catch (err) {
      console.error('Error saving session', err);
      this.saveError.set(`Couldn't save the session: ${err.message ?? err}`);
    } finally {
      this.saving.set(false);
    }
  }

  async delete(session: Session) {
    if (
      this.busy() ||
      !confirm(`Delete "${session.title || 'this session'}"? This can't be undone.`)
    ) {
      return;
    }
    this.deleting.set(true);
    this.saveError.set('');
    try {
      await Promise.all([
        this.ds.delete('schedule', session),
        set(this.ds.ref(`adminNotes/${session.$key}`), null),
      ]);
      this.finished = true;
      await this.router.navigateByUrl(this.back.path);
    } catch (err) {
      console.error('Error deleting session', err);
      this.saveError.set(`Couldn't delete the session: ${err.message ?? err}`);
    } finally {
      this.deleting.set(false);
    }
  }

  async deleteSpeakerFromSession(session: Session, speakerKey: string) {
    this.saveError.set('');
    try {
      await this.ds.deleteSpeakerFromSession(session, speakerKey);
    } catch (err) {
      console.error('Error deleting speaker from session', err);
      this.saveError.set(`Couldn't remove the speaker: ${err.message ?? err}`);
    }
  }
  getValues(obj) {
    return Object.keys(obj).map((key) => obj[key]);
  }
}
// @Pipe({
//     name: 'getSpeaker',
//     standalone: true,
// })
// export class getSpeaker implements PipeTransform {
//     constructor(private ds: DataService) {
//         console.log('constructing pipe with ds', ds);
//     }

//     transform(value: string, destination: string): any {
//         if (value && destination && this.ds) {
//             console.log('generating observable for speaker at', value);
//             return this.ds
//                 .getSpeaker(value)
//                 .pipe(tap((speaker) => console.log('showing data for speaker', speaker)));
//         }
//     }
// }
