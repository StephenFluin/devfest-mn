import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adjacentPhoto, GalleryComponent, groupPhotosByYear, Photo } from './gallery.component';

const photo = (year: string, name: string): Photo => ({
  year,
  url: `/a/images/gallery/${year}/${name}.jpg`,
  thumbnail: `/a/images/gallery-thumbs/${year}/${name}.webp`,
});

describe('groupPhotosByYear', () => {
  it('groups photos by year sorted newest first', () => {
    const groups = groupPhotosByYear([
      photo('2023', 'a'),
      photo('2025', 'b'),
      photo('2023', 'c'),
      photo('2024', 'd'),
    ]);
    expect(groups.map((g) => g.year)).toEqual([2025, 2024, 2023]);
    expect(groups[2].photos.map((p) => p.url)).toEqual([
      '/a/images/gallery/2023/a.jpg',
      '/a/images/gallery/2023/c.jpg',
    ]);
  });

  it('returns an empty list for empty or undefined input', () => {
    expect(groupPhotosByYear([])).toEqual([]);
    expect(groupPhotosByYear(undefined)).toEqual([]);
  });
});

describe('adjacentPhoto', () => {
  const list = [photo('2025', 'a'), photo('2025', 'b'), photo('2024', 'c')];

  it('moves forward and backward and wraps across boundaries', () => {
    expect(adjacentPhoto(list, list[0].url, 1)).toEqual(list[1]);
    expect(adjacentPhoto(list, list[2].url, 1)).toEqual(list[0]);
    expect(adjacentPhoto(list, list[0].url, -1)).toEqual(list[2]);
  });

  it('returns null when the list is empty or the URL is not found', () => {
    expect(adjacentPhoto([], list[0].url, 1)).toBeNull();
    expect(adjacentPhoto(list, '/missing.jpg', 1)).toBeNull();
  });
});

describe('GalleryComponent', () => {
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [GalleryComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    document.body.style.overflow = '';
  });

  afterEach(() => {
    httpTesting.verify();
    document.body.style.overflow = '';
  });

  function stubDialogMethods(dialog: HTMLDialogElement) {
    const showModal = vi.fn(() => {
      dialog.setAttribute('open', '');
    });
    const close = vi.fn(() => {
      dialog.removeAttribute('open');
      dialog.dispatchEvent(new Event('close'));
    });
    dialog.showModal = showModal;
    dialog.close = close;
    return { showModal, close };
  }

  it('shows loading then empty state when the gallery has no photos', async () => {
    const fixture = TestBed.createComponent(GalleryComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Loading photos');

    httpTesting.expectOne('/api/gallery').flush([]);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No photos yet.');
  });

  it('opens a modal dialog, navigates via buttons and arrow keys, and restores focus on close', async () => {
    const fixture = TestBed.createComponent(GalleryComponent);
    fixture.detectChanges();

    const photos = [photo('2024', 'old'), photo('2025', 'first'), photo('2025', 'second')];
    httpTesting.expectOne('/api/gallery').flush(photos);
    await fixture.whenStable();
    fixture.detectChanges();

    const buttons = fixture.nativeElement.querySelectorAll(
      'button.photo-item',
    ) as NodeListOf<HTMLButtonElement>;
    expect(buttons.length).toBe(3);
    expect(buttons[0].querySelector('img')?.getAttribute('alt')).toBe(
      'DevFestMN 2025 photo 1 of 2',
    );
    expect(buttons[1].querySelector('img')?.getAttribute('alt')).toBe(
      'DevFestMN 2025 photo 2 of 2',
    );
    expect(buttons[2].querySelector('img')?.getAttribute('alt')).toBe(
      'DevFestMN 2024 photo 1 of 1',
    );

    const dialog = fixture.nativeElement.querySelector('dialog.lightbox') as HTMLDialogElement;
    const { showModal, close } = stubDialogMethods(dialog);

    const focusSpy = vi.spyOn(buttons[0], 'focus');
    buttons[0].click();
    fixture.detectChanges();

    expect(showModal).toHaveBeenCalledTimes(1);
    expect(document.body.style.overflow).toBe('hidden');
    expect(fixture.componentInstance.selectedPhoto()).toEqual(photos[1]);
    expect(fixture.nativeElement.querySelector('#lightbox-caption')?.textContent).toContain(
      '2025 · Photo 1 of 3',
    );

    const nextBtn = fixture.nativeElement.querySelector(
      'button.nav-button.next',
    ) as HTMLButtonElement;
    nextBtn.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedPhoto()).toEqual(photos[2]);

    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedPhoto()).toEqual(photos[0]);

    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedPhoto()).toEqual(photos[2]);

    const closeBtn = fixture.nativeElement.querySelector(
      'button.close-button',
    ) as HTMLButtonElement;
    closeBtn.click();
    fixture.detectChanges();

    expect(close).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.selectedPhoto()).toBeNull();
    expect(document.body.style.overflow).toBe('');
    expect(focusSpy).toHaveBeenCalledTimes(1);
  });

  it('closes on backdrop click and unlocks scroll if destroyed while open', async () => {
    const fixture = TestBed.createComponent(GalleryComponent);
    fixture.detectChanges();
    httpTesting.expectOne('/api/gallery').flush([photo('2025', 'only')]);
    await fixture.whenStable();
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('dialog.lightbox') as HTMLDialogElement;
    const { close } = stubDialogMethods(dialog);
    const thumb = fixture.nativeElement.querySelector('button.photo-item') as HTMLButtonElement;

    thumb.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button.nav-button')).toBeNull();

    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(close).toHaveBeenCalledTimes(1);
    expect(document.body.style.overflow).toBe('');

    thumb.click();
    fixture.detectChanges();
    expect(document.body.style.overflow).toBe('hidden');

    fixture.destroy();
    expect(document.body.style.overflow).toBe('');
  });
});
