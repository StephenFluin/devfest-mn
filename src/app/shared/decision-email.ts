import { environment } from '../../environments/environment';
import { eventDateDisplay } from './event-date';

/** Titles of the sessions one person is hearing about, by what was decided. */
export interface DecisionNews {
  accepted: string[];
  waitlisted: string[];
  rejected: string[];
}

const list = (titles: string[]) => titles.map((title) => `- ${title}`);
const several = (titles: string[], one: string, many: string) => (titles.length > 1 ? many : one);
const signOff = ['', 'Thanks,', 'The DevFestMN team'];

const speakerPage = (link: string) => [
  'Please tell us whether you can make it, and fill in your speaker profile, on your private speaker page:',
  '',
  link,
  '',
  "Anyone with this link can edit your profile, so please don't share it.",
];

/** One email to a submitter covering every session of theirs with news. */
export function decisionEmail(name: string, news: DecisionNews, link?: string) {
  const { accepted, waitlisted, rejected } = news;
  const year = environment.year;
  const lines = [`Hi ${name},`, '', `Thank you for submitting to DevFestMN ${year}.`];
  if (accepted.length) {
    lines.push(
      '',
      `We'd love to have you speak on ${eventDateDisplay()}! We accepted:`,
      '',
      ...list(accepted),
      '',
      ...speakerPage(link),
    );
  }
  if (waitlisted.length) {
    lines.push(
      '',
      several(
        waitlisted,
        "This session is on our waitlist. We'll write again if a place opens up:",
        "These sessions are on our waitlist. We'll write again if a place opens up:",
      ),
      '',
      ...list(waitlisted),
    );
  }
  if (rejected.length) {
    lines.push(
      '',
      accepted.length || waitlisted.length
        ? several(rejected, "We couldn't fit this one in:", "We couldn't fit these in:")
        : "We had more good sessions than places this year, and we weren't able to select:",
      '',
      ...list(rejected),
    );
    if (!accepted.length && !waitlisted.length) {
      lines.push('', "We hope you'll join us anyway, and submit again next year.");
    }
  }
  return {
    subject: accepted.length
      ? `You're speaking at DevFestMN ${year}!`
      : waitlisted.length
        ? `You're on the DevFestMN ${year} waitlist`
        : `Your DevFestMN ${year} submission`,
    text: [...lines, ...signOff].join('\n'),
  };
}

/** For someone named as a co-speaker, who may not have heard of the submission. */
export function coSpeakerEmail(name: string, submitter: string, titles: string[], link: string) {
  return {
    subject: `You're speaking at DevFestMN ${environment.year}!`,
    text: [
      `Hi ${name},`,
      '',
      `${submitter} named you as a co-speaker at DevFestMN ${environment.year} on ${eventDateDisplay()}, and we accepted:`,
      '',
      ...list(titles),
      '',
      ...speakerPage(link),
      ...signOff,
    ].join('\n'),
  };
}
