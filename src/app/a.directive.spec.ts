import { isExternalHttpLink } from './a.directive';

describe('isExternalHttpLink', () => {
  const anchor = (href: string) => {
    const a = document.createElement('a');
    a.href = href;
    return a;
  };

  it('returns true for external http and https links', () => {
    expect(isExternalHttpLink(anchor('https://gdgtc.com'), 'devfest.mn')).toBe(true);
    expect(isExternalHttpLink(anchor('http://example.org/docs'), 'devfest.mn')).toBe(true);
  });

  it('returns false for same-host links', () => {
    expect(isExternalHttpLink(anchor('https://devfest.mn/schedule'), 'devfest.mn')).toBe(false);
  });

  it('returns false for mailto, tel, and hash links so they do not open blank tabs', () => {
    expect(isExternalHttpLink(anchor('mailto:info@devfest.mn'), 'devfest.mn')).toBe(false);
    expect(isExternalHttpLink(anchor('tel:+16125551234'), 'devfest.mn')).toBe(false);
    expect(isExternalHttpLink(anchor('#tickets'), window.location.hostname)).toBe(false);
  });
});
