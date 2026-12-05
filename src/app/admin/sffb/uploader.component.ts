import { Component, computed, inject, input, output, resource, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ref as dbRef, push, remove } from 'firebase/database';
import { getStorage, ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { DATABASE, FIREBASE_APP, listResource } from '../../realtime-data/firebase';
import {
  ALLOWED_PHOTO_TYPES,
  resolveDownloadUrls,
  ResolvedPhoto,
  storageErrorMessage,
  uniquePhotoName,
  validatePhotoFile,
} from './photo-upload';

export interface Image {
  path: string;
  filename: string;
  $key?: string;
}

@Component({
  selector: 'app-sffb-uploader',
  template: `
    <div class="actions">
      <label class="upload" [class.busy]="uploading()">
        <input
          type="file"
          [accept]="acceptTypes"
          (change)="upload($any($event.target))"
          [disabled]="uploading()"
        />
        {{ uploading() ? 'Uploading…' : 'Upload a photo' }}
      </label>
      @if (error()) {
        <span class="status error" role="alert">{{ error() }}</span>
      }
    </div>
    @if (images().length) {
      <ul class="gallery" aria-label="Uploaded photos">
        @for (img of images(); track img.$key; let i = $index) {
          @let resolved = downloadUrls()[i];
          @let url = resolved?.url;
          <li [class.current]="url && url === current()">
            @if (url) {
              <img [src]="url" [alt]="img.filename" />
            } @else if (resolved?.failed) {
              <span class="placeholder muted">File missing</span>
            } @else {
              <span class="placeholder muted">Loading…</span>
            }
            <div class="tile-actions">
              <button
                mat-flat-button
                type="button"
                [disabled]="!url || url === current() || deletingKey() === img.$key"
                (click)="selected.emit(url)"
              >
                {{ url && url === current() ? 'Current photo' : 'Use this photo' }}
              </button>
              <button
                mat-button
                class="danger"
                type="button"
                [disabled]="deletingKey() === img.$key"
                (click)="delete(img, url)"
                [attr.aria-label]="'Delete ' + img.filename"
              >
                {{ deletingKey() === img.$key ? 'Deleting…' : 'Delete' }}
              </button>
            </div>
          </li>
        }
      </ul>
    } @else {
      <p class="muted">No photos uploaded yet.</p>
    }
  `,
  styles: `
    :host {
      display: block;
    }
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
    .gallery {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
      gap: 16px;
      list-style: none;
      padding: 0;
      margin: 16px 0 0;
    }
    .gallery li {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 8px;
      border-radius: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
    }
    .gallery li.current {
      border: 2px solid var(--mat-sys-primary);
    }
    .gallery img,
    .placeholder {
      width: 100%;
      aspect-ratio: 1;
      object-fit: cover;
      border-radius: 8px;
      display: grid;
      place-items: center;
      background: var(--mat-sys-surface-container);
    }
    .tile-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
  `,
  imports: [MatButtonModule],
})
export class UploaderComponent {
  db = inject(DATABASE);

  /**
   * The name of the folder for images
   * eg. devfest2026/speakers/<key>
   */
  readonly folder = input<string>(undefined);
  readonly maxAge = input(604800);
  readonly acceptTypes = ALLOWED_PHOTO_TYPES.join(',');

  private storage = getStorage(inject(FIREBASE_APP));

  images = listResource<Image>(
    () => (this.folder() ? dbRef(this.db, `/${this.folder()}/images`) : undefined),
    '$key',
  );

  private downloadUrlsResource = resource({
    params: () => this.images(),
    loader: async ({ params }) =>
      resolveDownloadUrls(
        await Promise.allSettled(
          params.map((image) => getDownloadURL(ref(this.storage, image.path))),
        ),
      ),
  });
  downloadUrls = computed<ResolvedPhoto[]>(() =>
    this.downloadUrlsResource.hasValue() ? this.downloadUrlsResource.value() : [],
  );

  /** The photo the speaker uses now, to mark it in the gallery. */
  readonly current = input<string | undefined>(undefined);
  /** A photo's download URL, when "Use this photo" is clicked. */
  readonly selected = output<string>();
  /** The deleted photo's download URL, when it was the active photo. */
  readonly deleted = output<string>();

  uploading = signal(false);
  deletingKey = signal<string | undefined>(undefined);
  error = signal('');

  async upload(inputBox: HTMLInputElement) {
    const selectedFile = inputBox.files?.[0];
    if (!selectedFile) return;
    const validationError = validatePhotoFile(selectedFile);
    if (validationError) {
      this.error.set(validationError);
      inputBox.value = '';
      return;
    }
    const folder = this.folder();
    if (!folder) return;
    const path = `/${folder}/${uniquePhotoName(selectedFile.name)}`;
    // Get the database reference in the injection context before awaiting.
    const imagesRef = dbRef(this.db, `/${folder}/images`);
    const storageRef = ref(this.storage, path);
    this.uploading.set(true);
    this.error.set('');
    let uploaded = false;
    try {
      // Cache files for up to a week.
      await uploadBytes(storageRef, selectedFile, {
        contentType: selectedFile.type,
        cacheControl: 'max-age=' + this.maxAge(),
      });
      uploaded = true;
      await push(imagesRef, { path, filename: selectedFile.name });
    } catch (err) {
      if (uploaded) {
        await deleteObject(storageRef).catch((cleanupErr) =>
          console.error('Unable to clean up uploaded file', path, cleanupErr),
        );
      }
      console.error('Unable to upload file', err);
      this.error.set(storageErrorMessage('upload', selectedFile.name, err));
    } finally {
      this.uploading.set(false);
      inputBox.value = '';
    }
  }

  async delete(image: Image, url?: string) {
    if (this.deletingKey() || !confirm(`Delete ${image.filename}?`)) return;
    const storagePath = image.path;
    const referencePath = `${this.folder()}/images/${image.$key}`;
    const storageRef = ref(this.storage, storagePath);
    const imageRef = dbRef(this.db, referencePath);
    this.deletingKey.set(image.$key);
    this.error.set('');
    try {
      try {
        await deleteObject(storageRef);
      } catch (err) {
        // Still remove the database entry if the Storage object is already gone.
        if (err?.code !== 'storage/object-not-found') {
          throw err;
        }
      }
      await remove(imageRef);
      if (url && url === this.current()) {
        this.deleted.emit(url);
      }
    } catch (err) {
      console.error('Unable to delete photo', storagePath, err);
      this.error.set(storageErrorMessage('delete', image.filename, err));
    } finally {
      this.deletingKey.set(undefined);
    }
  }
}
