import { slidesFileType, slidesUrl } from './slides';

describe('slidesUrl', () => {
  it('keeps an http or https link, trimmed', () => {
    expect(slidesUrl('  https://example.com/deck.pdf ')).toEqual({
      url: 'https://example.com/deck.pdf',
    });
    expect(slidesUrl('http://example.com/talk')).toEqual({ url: 'http://example.com/talk' });
  });

  it('clears the link with null when it is empty or missing', () => {
    for (const value of ['', '   ', null, undefined]) {
      expect(slidesUrl(value)).toEqual({ url: null });
    }
  });

  it('refuses links that are not web addresses', () => {
    for (const value of ['javascript:alert(1)', 'data:text/html,hi', 'example.com/deck', 42]) {
      expect(slidesUrl(value)).toHaveProperty('error');
    }
  });

  it('refuses links that are too long', () => {
    expect(slidesUrl(`https://example.com/${'a'.repeat(2048)}`)).toHaveProperty('error');
  });
});

describe('slidesFileType', () => {
  it('picks the content type from the extension', () => {
    expect(slidesFileType({ name: 'Talk.PDF', size: 1000 })).toEqual({
      contentType: 'application/pdf',
    });
    expect(slidesFileType({ name: 'talk.key', size: 1000 })).toEqual({
      contentType: 'application/vnd.apple.keynote',
    });
  });

  it('refuses other files, empty files and files of 50 MB or more', () => {
    expect(slidesFileType({ name: 'talk.exe', size: 1000 })).toHaveProperty('error');
    expect(slidesFileType({ name: 'constructor', size: 1000 })).toHaveProperty('error');
    expect(slidesFileType({ name: 'talk.pdf', size: 0 })).toHaveProperty('error');
    expect(slidesFileType({ name: 'talk.pdf', size: 50 * 1024 * 1024 })).toHaveProperty('error');
  });
});
