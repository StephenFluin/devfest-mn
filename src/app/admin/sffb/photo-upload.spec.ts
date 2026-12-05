import {
  MAX_PHOTO_BYTES,
  resolveDownloadUrls,
  storageErrorMessage,
  uniquePhotoName,
  validatePhotoFile,
} from './photo-upload';

describe('validatePhotoFile', () => {
  it('accepts PNG, JPEG, and WebP files smaller than 5 MB', () => {
    expect(validatePhotoFile({ type: 'image/png', size: 1024 })).toBeNull();
    expect(validatePhotoFile({ type: 'image/jpeg', size: MAX_PHOTO_BYTES - 1 })).toBeNull();
    expect(validatePhotoFile({ type: 'image/webp', size: 1 })).toBeNull();
  });

  it('rejects unsupported types, empty files, and files at or over 5 MB', () => {
    expect(validatePhotoFile({ type: 'image/gif', size: 1024 })).toMatch(/PNG, JPEG, or WebP/);
    expect(validatePhotoFile({ type: 'image/svg+xml', size: 1024 })).toMatch(/PNG, JPEG, or WebP/);
    expect(validatePhotoFile({ type: 'image/png', size: 0 })).toMatch(/smaller than 5 MB/);
    expect(validatePhotoFile({ type: 'image/jpeg', size: MAX_PHOTO_BYTES })).toMatch(
      /smaller than 5 MB/,
    );
  });
});

describe('uniquePhotoName', () => {
  it('prefixes with the id and produces a single path segment', () => {
    expect(uniquePhotoName('headshot.jpg', 'abc-123')).toBe('abc-123-headshot.jpg');
    expect(uniquePhotoName('my/dir/photo (1).png', 'abc')).toBe('abc-my-dir-photo__1_.png');
    expect(uniquePhotoName('my/dir/photo (1).png', 'abc')).not.toContain('/');
  });

  it('avoids collisions for repeated uploads of the same filename', () => {
    expect(uniquePhotoName('headshot.jpg', 'id-1')).not.toBe(
      uniquePhotoName('headshot.jpg', 'id-2'),
    );
  });

  it('falls back to the id when the filename has no usable characters', () => {
    expect(uniquePhotoName('   ', 'abc')).toBe('abc');
    expect(uniquePhotoName('...', 'abc')).toBe('abc');
  });
});

describe('resolveDownloadUrls', () => {
  it('keeps resolved URLs when another file is missing', () => {
    const resolved = resolveDownloadUrls([
      { status: 'fulfilled', value: 'https://example.com/1.jpg' },
      { status: 'rejected', reason: new Error('storage/object-not-found') },
      { status: 'fulfilled', value: 'https://example.com/3.jpg' },
    ]);
    expect(resolved).toEqual([
      { url: 'https://example.com/1.jpg' },
      { failed: true },
      { url: 'https://example.com/3.jpg' },
    ]);
  });
});

describe('storageErrorMessage', () => {
  it('explains the Firebase Storage admin claim on storage/unauthorized', () => {
    expect(storageErrorMessage('upload', 'a.jpg', { code: 'storage/unauthorized' })).toMatch(
      /Firebase Storage admin role/,
    );
    expect(storageErrorMessage('delete', 'a.jpg', { code: 'storage/unauthorized' })).toMatch(
      /Firebase Storage admin role/,
    );
  });

  it('falls back to a clear action message for other errors', () => {
    expect(storageErrorMessage('upload', 'headshot.jpg', new Error('offline'))).toBe(
      "Couldn't upload headshot.jpg.",
    );
    expect(storageErrorMessage('delete', 'headshot.jpg', new Error('offline'))).toBe(
      "Couldn't delete headshot.jpg.",
    );
  });
});
