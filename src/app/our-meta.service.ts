import { Title, Meta } from '@angular/platform-browser';
import { environment } from '../environments/environment';
import { Injectable, effect, inject, signal, DOCUMENT } from '@angular/core';
import { eventDateDisplay, siteDescription } from './shared/event-date';

const defaultImageAlt = () =>
  `${environment.siteName} ${environment.year}, ${eventDateDisplay()}, Twin Cities developer conference`;

/** What a page tells search engines and social sites about itself, all in the document head. */
@Injectable({ providedIn: 'root' })
export class OurMeta {
  title = inject(Title);
  meta = inject(Meta);
  private doc = inject(DOCUMENT);

  setTitle(title: string) {
    this.applyTitle(`${title} | ${environment.siteName}`);
  }
  clearTitle() {
    this.applyTitle(`${environment.siteName} ${environment.year}`);
  }

  /** The page's own description, or undefined for the site's. */
  private description = signal<string | undefined>(undefined);
  /** Whether the page shows the site's share image, whose alt text has the event date in it. */
  private siteImage = signal(false);

  constructor() {
    // The site's description and image text say when the event is, which can arrive (or be changed
    // by an admin) after the page has started, so these follow it.
    effect(() => this.applyDescription(this.description() ?? siteDescription()));
    effect(() => {
      if (this.siteImage()) this.applyImageAlt(defaultImageAlt());
    });
  }

  setDescription(description?: string) {
    this.description.set(description);
  }

  private applyDescription(description: string) {
    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ name: 'twitter:description', content: description });
  }

  /** Point search engines and social cards at the absolute URL for `path` (no leading slash). */
  setCanonical(path: string) {
    const url = path ? `${environment.siteUrl}/${path}` : environment.siteUrl;
    let canonical = this.doc.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = this.doc.createElement('link');
      canonical.rel = 'canonical';
      this.doc.head.appendChild(canonical);
    }
    canonical.href = url;
    this.meta.updateTag({ property: 'og:url', content: url });
  }

  /** A full page title, used as-is without the site name appended. */
  setPageTitle(title: string) {
    this.applyTitle(title);
  }

  /**
   * The image shown when the page is shared. Width and height are only given for images whose
   * size is known (like generated 1200x630 cards); otherwise the tags are removed.
   */
  setImage(
    url = `${environment.siteUrl}${environment.socialImage}`,
    alt?: string,
    size: { width: number; height: number } | undefined = url.endsWith(environment.socialImage)
      ? { width: 1200, height: 630 }
      : undefined,
  ) {
    this.meta.updateTag({ property: 'og:image', content: url });
    this.meta.updateTag({ name: 'twitter:image', content: url });
    this.siteImage.set(!alt);
    this.applyImageAlt(alt || defaultImageAlt());
    if (size) {
      this.meta.updateTag({ property: 'og:image:width', content: String(size.width) });
      this.meta.updateTag({ property: 'og:image:height', content: String(size.height) });
    } else {
      this.meta.removeTag('property="og:image:width"');
      this.meta.removeTag('property="og:image:height"');
    }
  }

  private applyImageAlt(alt: string) {
    this.meta.updateTag({ property: 'og:image:alt', content: alt });
    this.meta.updateTag({ name: 'twitter:image:alt', content: alt });
  }

  /** og:type: 'website' for most pages, 'profile' for a person. */
  setType(type: 'website' | 'profile' = 'website') {
    this.meta.updateTag({ property: 'og:type', content: type });
  }

  /** The page's schema.org structured data (JSON-LD), replacing any the page had; null removes it. */
  setStructuredData(data: object | null) {
    this.doc.head
      .querySelectorAll('script[type="application/ld+json"]')
      .forEach((script) => script.remove());
    if (data) {
      const script = this.doc.createElement('script');
      script.type = 'application/ld+json';
      script.textContent = JSON.stringify(data);
      this.doc.head.appendChild(script);
    }
  }

  /**
   * Tells AI assistants and other tools where the page's Markdown copy is (an absolute URL; see
   * shared/llms.ts), with a <link rel="alternate" type="text/markdown">; null removes it. Every
   * page also links /llms.txt, from index.html.
   */
  setMarkdown(url: string | null) {
    let alternate = this.doc.head.querySelector<HTMLLinkElement>('link#page-markdown');
    if (!url) {
      alternate?.remove();
      return;
    }
    if (!alternate) {
      alternate = this.doc.createElement('link');
      alternate.id = 'page-markdown';
      alternate.rel = 'alternate';
      alternate.type = 'text/markdown';
      alternate.title = 'This page as Markdown';
      this.doc.head.appendChild(alternate);
    }
    alternate.href = url;
  }

  /**
   * Back to the site defaults for the share image, page type, structured data, and Markdown copy,
   * so nothing carries over from the previous page. Title, description, and canonical come from
   * the route.
   */
  reset() {
    this.setImage();
    this.setType();
    this.setStructuredData(null);
    this.setMarkdown(null);
  }

  private applyTitle(title: string) {
    this.title.setTitle(title);
    this.meta.updateTag({ property: 'og:title', content: title });
    this.meta.updateTag({ name: 'twitter:title', content: title });
  }
}
