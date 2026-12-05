import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { httpResource } from '@angular/common/http';

export interface Photo {
  url: string;
  thumbnail: string;
  year: string;
}

export interface YearPhotoGroup {
  year: number;
  photos: Photo[];
}

/** Groups gallery photos by year, newest year first. */
export function groupPhotosByYear(photos: Photo[] | undefined): YearPhotoGroup[] {
  if (!photos?.length) return [];
  const groups = new Map<number, Photo[]>();
  for (const photo of photos) {
    const year = parseInt(photo.year, 10);
    const list = groups.get(year) ?? [];
    list.push(photo);
    groups.set(year, list);
  }
  return [...groups.entries()]
    .map(([year, list]) => ({ year, photos: list }))
    .sort((a, b) => b.year - a.year);
}

/** Returns the photo `offset` steps from `currentUrl` in display order, wrapping at the ends. */
export function adjacentPhoto(
  allPhotos: Photo[],
  currentUrl: string,
  offset: number,
): Photo | null {
  if (!allPhotos.length) return null;
  const index = allPhotos.findIndex((photo) => photo.url === currentUrl);
  if (index === -1) return null;
  const len = allPhotos.length;
  return allPhotos[(((index + offset) % len) + len) % len];
}

@Component({
  selector: 'app-gallery',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [],
  template: `
    <div class="gallery-container">
      <h1>Photo Gallery</h1>

      @if (photoData.error()) {
        <p class="gallery-status" role="alert">
          The photo gallery couldn't be loaded. Please try again later.
        </p>
      } @else if (photoData.isLoading()) {
        <p class="gallery-status" role="status">Loading photos…</p>
      } @else if (!photosByYear().length) {
        <p class="gallery-status">No photos yet.</p>
      }
      <div class="year-sections">
        @for (yearGroup of photosByYear(); track yearGroup.year) {
          <div class="year-section">
            <h2 class="year-header">{{ yearGroup.year }}</h2>
            <div class="photo-grid">
              @for (photo of yearGroup.photos; track photo.url; let i = $index) {
                <button
                  type="button"
                  class="photo-item"
                  (click)="open(photo, $any($event.currentTarget))"
                >
                  <img
                    [src]="photo.thumbnail"
                    loading="lazy"
                    [alt]="
                      'DevFestMN ' +
                      yearGroup.year +
                      ' photo ' +
                      (i + 1) +
                      ' of ' +
                      yearGroup.photos.length
                    "
                    class="thumbnail"
                  />
                </button>
              }
            </div>
          </div>
        }
      </div>

      <dialog
        #lightbox
        class="lightbox"
        tabindex="-1"
        aria-modal="true"
        aria-labelledby="lightbox-caption"
        (close)="onDialogClose()"
        (click)="onBackdropClick($event)"
        (keydown)="onDialogKeydown($event)"
      >
        @if (selectedPhoto(); as selected) {
          <div class="lightbox-body">
            <button
              #closeBtn
              class="lightbox-btn close-button"
              type="button"
              aria-label="Close photo"
              (click)="closeFullscreen()"
            >
              ×
            </button>
            <div class="lightbox-stage">
              @if (allPhotos().length > 1) {
                <button
                  type="button"
                  class="lightbox-btn nav-button prev"
                  aria-label="Previous photo"
                  (click)="navigate(-1)"
                >
                  ‹
                </button>
              }
              <img
                [src]="selected.url"
                [alt]="
                  'DevFestMN ' +
                  selected.year +
                  ' photo ' +
                  (selectedIndex() + 1) +
                  ' of ' +
                  allPhotos().length
                "
                class="fullscreen-image"
              />
              @if (allPhotos().length > 1) {
                <button
                  type="button"
                  class="lightbox-btn nav-button next"
                  aria-label="Next photo"
                  (click)="navigate(1)"
                >
                  ›
                </button>
              }
            </div>
            <p id="lightbox-caption" class="photo-info" aria-live="polite">
              {{ selected.year }} · Photo {{ selectedIndex() + 1 }} of {{ allPhotos().length }}
            </p>
          </div>
        }
      </dialog>
    </div>
  `,
  styles: `
    .gallery-container {
      padding: 2rem;
      max-width: 1200px;
      margin: 0 auto;
    }

    h1,
    .gallery-status {
      text-align: center;
    }

    h1 {
      margin-bottom: 2rem;
      color: var(--color-text);
    }

    .year-sections {
      display: grid;
      gap: 3rem;
    }

    .year-section {
      display: grid;
      gap: 1.5rem;
    }

    .year-header {
      font-size: 2rem;
      font-weight: 600;
      color: var(--color-text);
      margin: 0;
      padding-bottom: 0.5rem;
      border-bottom: 3px solid #4285f4;
      width: fit-content;
    }

    .photo-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(350px, 100%), 1fr));
      gap: 1.5rem;
    }

    .photo-item {
      display: block;
      width: 100%;
      padding: 0;
      border: 0;
      background: none;
      cursor: pointer;
      border-radius: 8px;
      overflow: hidden;
      transition:
        transform 0.3s ease,
        box-shadow 0.3s ease;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    }

    .photo-item:hover {
      transform: translateY(-4px);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.15);
    }

    .photo-item:focus-visible,
    .lightbox-btn:focus-visible {
      outline: 3px solid #4285f4;
      outline-offset: 2px;
    }

    .thumbnail {
      width: 100%;
      height: 280px;
      object-fit: cover;
      display: block;
    }

    .lightbox {
      border: 0;
      padding: 0;
      background: transparent;
      max-width: 96vw;
      max-height: 96vh;
      overflow: visible;
      color: #fff;
    }

    .lightbox::backdrop {
      background: rgba(0, 0, 0, 0.9);
    }

    .lightbox-body {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.75rem;
      padding: 0.5rem;
    }

    .lightbox-stage {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }

    .lightbox-btn {
      background: rgba(0, 0, 0, 0.55);
      border: 1px solid rgba(255, 255, 255, 0.35);
      border-radius: 50%;
      color: #fff;
      cursor: pointer;
      width: 2.75rem;
      height: 2.75rem;
      font-size: 1.75rem;
      line-height: 1;
      display: grid;
      place-items: center;
      flex-shrink: 0;
      padding: 0;
    }

    .close-button {
      align-self: flex-end;
    }

    .lightbox-btn:hover {
      background: rgba(255, 255, 255, 0.2);
    }

    .fullscreen-image {
      max-width: min(82vw, 1000px);
      max-height: 78vh;
      object-fit: contain;
      border-radius: 8px;
      display: block;
    }

    .photo-info {
      margin: 0;
      font-weight: 500;
    }

    @media (max-width: 768px) {
      .gallery-container {
        padding: 1rem;
      }

      .photo-grid {
        grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr));
        gap: 1rem;
      }

      .fullscreen-image {
        max-width: 72vw;
        max-height: 72vh;
      }

      .lightbox-btn {
        width: 2.25rem;
        height: 2.25rem;
        font-size: 1.5rem;
      }
    }
  `,
})
export class GalleryComponent {
  photoData = httpResource<Photo[]>(() => '/api/gallery');
  photosByYear = computed(() => groupPhotosByYear(this.photoData.value()));
  allPhotos = computed(() => this.photosByYear().flatMap((group) => group.photos));

  selectedPhoto = signal<Photo | null>(null);
  selectedIndex = computed(() => {
    const selected = this.selectedPhoto();
    return selected ? this.allPhotos().findIndex((photo) => photo.url === selected.url) : -1;
  });

  private document = inject(DOCUMENT);
  private destroyRef = inject(DestroyRef);
  private injector = inject(Injector);
  private lightbox = viewChild<ElementRef<HTMLDialogElement>>('lightbox');
  private closeBtn = viewChild<ElementRef<HTMLButtonElement>>('closeBtn');
  private trigger: HTMLElement | null = null;
  private savedBodyOverflow: string | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.unlockBodyScroll());
  }

  open(photo: Photo, trigger?: HTMLElement): void {
    this.trigger = trigger ?? null;
    this.selectedPhoto.set(photo);
    this.lockBodyScroll();
    const dialog = this.lightbox()?.nativeElement;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
    afterNextRender(
      () => {
        if (this.lightbox()?.nativeElement.open) {
          this.closeBtn()?.nativeElement.focus();
        }
      },
      { injector: this.injector },
    );
  }

  closeFullscreen(): void {
    const dialog = this.lightbox()?.nativeElement;
    if (dialog?.open) {
      dialog.close();
    } else {
      this.onDialogClose();
    }
  }

  onDialogClose(): void {
    this.selectedPhoto.set(null);
    this.unlockBodyScroll();
    const trigger = this.trigger;
    this.trigger = null;
    trigger?.focus();
  }

  private lockBodyScroll(): void {
    if (this.savedBodyOverflow === null) {
      this.savedBodyOverflow = this.document.body.style.overflow;
      this.document.body.style.overflow = 'hidden';
    }
  }

  private unlockBodyScroll(): void {
    if (this.savedBodyOverflow !== null) {
      this.document.body.style.overflow = this.savedBodyOverflow;
      this.savedBodyOverflow = null;
    }
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === this.lightbox()?.nativeElement) {
      this.closeFullscreen();
    }
  }

  onDialogKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.navigate(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.navigate(1);
    }
  }

  navigate(offset: number): void {
    const selected = this.selectedPhoto();
    if (!selected) return;
    const next = adjacentPhoto(this.allPhotos(), selected.url, offset);
    if (next) {
      this.selectedPhoto.set(next);
    }
  }
}
