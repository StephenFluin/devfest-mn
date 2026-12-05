/** Matches storage.rules for speaker headshots. */
export const ALLOWED_PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export interface ResolvedPhoto {
  url?: string;
  failed?: boolean;
}

/** Returns an error message if `file` breaks the Storage rules, or null if it's allowed. */
export function validatePhotoFile(file: { type: string; size: number }): string | null {
  const allowed = (ALLOWED_PHOTO_TYPES as readonly string[]).includes(file.type);
  if (!allowed || file.size <= 0 || file.size >= MAX_PHOTO_BYTES) {
    return 'Choose a PNG, JPEG, or WebP image smaller than 5 MB.';
  }
  return null;
}

/**
 * A collision-free single-segment Storage filename for an uploaded photo, so uploading two files
 * with the same name never overwrites the earlier object.
 */
export function uniquePhotoName(filename: string, id: string = crypto.randomUUID()): string {
  const cleaned = filename
    .trim()
    .replace(/[/\\]+/g, '-')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 80);
  return cleaned ? `${id}-${cleaned}` : id;
}

/** Maps Promise.allSettled results from getDownloadURL so one missing file doesn't break the rest. */
export function resolveDownloadUrls(results: PromiseSettledResult<string>[]): ResolvedPhoto[] {
  return results.map((result) =>
    result.status === 'fulfilled' ? { url: result.value } : { failed: true },
  );
}

/** User-facing message for a Storage upload or delete failure, surfacing the admin-claim hint. */
export function storageErrorMessage(
  action: 'upload' | 'delete',
  filename: string,
  error: unknown,
): string {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'storage/unauthorized') {
    return action === 'upload'
      ? 'Photo uploads require the Firebase Storage admin role. You can also paste a photo URL.'
      : 'Deleting photos requires the Firebase Storage admin role.';
  }
  return action === 'upload' ? `Couldn't upload ${filename}.` : `Couldn't delete ${filename}.`;
}
