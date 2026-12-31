import { coSpeakerEmail, decisionEmail } from './decision-email';

const none = { accepted: [], waitlisted: [], rejected: [] };
const link = 'https://example.com/speaker-edit/token/edit';

describe('decisionEmail', () => {
  it('covers every decision in one email', () => {
    const { subject, text } = decisionEmail(
      'Ada',
      { accepted: ['Yes'], waitlisted: ['Later'], rejected: ['No'] },
      link,
    );
    expect(subject).toContain("You're speaking");
    for (const part of ['- Yes', '- Later', '- No', link]) expect(text).toContain(part);
  });

  it('gives no speaker link without an acceptance', () => {
    const rejected = decisionEmail('Ada', { ...none, rejected: ['No'] });
    expect(rejected.text).not.toContain('speaker page');
    expect(rejected.text).not.toContain('undefined');
    expect(rejected.subject).not.toContain('speaking');
    expect(decisionEmail('Ada', { ...none, waitlisted: ['Later'] }).subject).toContain('waitlist');
  });

  it('tells co-speakers who named them', () => {
    expect(coSpeakerEmail('Grace', 'Ada', ['Yes'], link).text).toContain('Ada named you');
  });
});
