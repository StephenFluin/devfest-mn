import { cfpDeadline, cfpStateAt } from './cfp-deadline';

describe('cfpStateAt', () => {
  const settings = { cfpCloses: '2026-10-20' };
  const deadline = cfpDeadline(settings.cfpCloses).getTime();

  it('closes at 11:59:59pm Minneapolis time on the close date', () => {
    expect(new Date(deadline).toISOString()).toBe('2026-10-21T04:59:59.000Z');
  });

  it('is open through the close date and closed after it', () => {
    expect(cfpStateAt(settings, deadline - 86_400_000)).toBe('open');
    expect(cfpStateAt(settings, deadline)).toBe('open');
    expect(cfpStateAt(settings, deadline + 1000)).toBe('closed');
  });

  it('is unannounced while no close date is set', () => {
    expect(cfpDeadline(undefined)).toBeNull();
    expect(cfpStateAt({}, deadline)).toBe('unannounced');
  });
});
