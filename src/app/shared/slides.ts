/**
 * A session's slides are a link, saved as its slidesUrl: either a file an admin uploaded to
 * Storage (devfest<year>/slides/<session>/), or wherever the speaker keeps them (Google Slides,
 * Speaker Deck, a PDF on their own site). Speakers can set the link from their edit page until a
 * day after their talk ends, like its title (see isSessionTitleLocked); admins can change it any time.
 */

/** Longest slides link we keep. */
export const MAX_SLIDES_URL = 2048;

/**
 * A slides link as typed, tidied for saving: null to clear it, or an error to show. Only http and
 * https links are kept, so a link on the public site can't run script.
 */
export function slidesUrl(value: unknown): { url: string | null } | { error: string } {
  if (value === undefined || value === null) return { url: null };
  if (typeof value !== 'string') return { error: 'The slides link needs to be a web address' };
  const trimmed = value.trim();
  if (!trimmed) return { url: null };
  if (trimmed.length > MAX_SLIDES_URL) {
    return { error: `Please keep the slides link under ${MAX_SLIDES_URL} characters` };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { error: 'The slides link needs to be a full web address, starting with https://' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { error: 'The slides link needs to be a full web address, starting with https://' };
  }
  return { url: parsed.href };
}

/**
 * Slide files admins can upload, by extension, with the content type they're stored with.
 * Browsers often don't know a type for Keynote files, so the extension decides. Matches
 * storage.rules.
 */
export const SLIDE_FILE_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  key: 'application/vnd.apple.keynote',
  odp: 'application/vnd.oasis.opendocument.presentation',
};
export const MAX_SLIDES_BYTES = 50 * 1024 * 1024;

/** The content type to upload a slides file with, or an error if storage.rules would refuse it. */
export function slidesFileType(file: {
  name: string;
  size: number;
}): { contentType: string } | { error: string } {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const contentType = Object.hasOwn(SLIDE_FILE_TYPES, extension)
    ? SLIDE_FILE_TYPES[extension]
    : undefined;
  if (!contentType || file.size <= 0 || file.size >= MAX_SLIDES_BYTES) {
    return { error: 'Choose a PDF, PowerPoint, Keynote or OpenDocument file smaller than 50 MB.' };
  }
  return { contentType };
}
