import { environment } from '../../environments/environment';
import { cfpStateAt } from './cfp-deadline';
import type { Session, Settings, Speaker } from './data.service';
import {
  formatMinnesotaTime,
  sessionEnd,
  sessionUrl,
  speakerUrl,
  ticketsOnSaleAt,
  travelMinutes,
  withOffset,
} from './event-data';
import { speakerLinks } from './speaker-links';
import { eventDateWithYear, siteDescription } from './event-date';

/**
 * The site as Markdown for AI assistants and other tools that read text rather than pages:
 * /llms.txt (see https://llmstxt.org) is an index of the event, and every published speaker and
 * session has a Markdown copy at its page's address plus ".md". The server builds them per request
 * (src/llms-routes.ts), and pages point to them from their <head> (see OurMeta.setMarkdown).
 *
 * Only what's live on the site appears: published speakers and sessions, times and rooms once the
 * schedule is announced, and the pages whose Site settings switch is on.
 */

/** Everything the Markdown is written from, already narrowed to what the public site shows. */
export interface LiveContent {
  /** Published sessions with a title. */
  sessions: Session[];
  /** Published speakers with a name. */
  speakers: Speaker[];
  settings: Settings;
}

/**
 * Narrows the database's schedule and speakers, as the REST API returns them (keyed by id), to
 * what the public site shows. Speakers are in name order and sessions in title order, as the
 * site lists them.
 */
export function liveContent(
  schedule: Record<string, Session> | null,
  speakers: Record<string, Speaker> | null,
  settings: Settings | null,
): LiveContent {
  const list = <T extends { published?: boolean }>(items: Record<string, T> | null) =>
    Object.entries(items ?? {})
      .filter(([, item]) => item?.published)
      .map(([$key, item]) => ({ ...item, $key }));
  const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });
  return {
    sessions: list(schedule)
      .filter((session) => session.title?.trim())
      .sort((a, b) => byText(a.title, b.title)),
    speakers: list(speakers)
      .filter((speaker) => speaker.name?.trim())
      .sort((a, b) => byText(a.name, b.name)),
    settings: settings ?? {},
  };
}

/** Where a speaker's or session's Markdown copy lives: its page's address plus ".md". */
export const speakerMarkdownUrl = (speaker: Speaker) => `${speakerUrl(speaker)}.md`;
export const sessionMarkdownUrl = (session: Session) => `${sessionUrl(session)}.md`;

const eventName = `${environment.siteName} ${environment.year}`;

/** Text people typed, on one line, so it can't break out of a list item or heading. */
const oneLine = (text: string | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
/** A Markdown link; brackets in the text are escaped so they don't end it early. */
const link = (text: string, url: string) =>
  `[${oneLine(text).replace(/[[\]\\]/g, '\\$&')}](${url})`;

const hasSchedule = ({ settings }: LiveContent) => settings.showSchedule === true;
const startOf = (session: Session) => new Date(withOffset(session.startTime)).getTime();

/** "11:15 AM – 12:15 PM", or '' before the schedule is announced or the session has a slot. */
function timeRange(session: Session, content: LiveContent): string {
  if (!hasSchedule(content) || !session.startTime) return '';
  const start = formatMinnesotaTime(session.startTime);
  const end = sessionEnd(session, content.sessions, travelMinutes(content.settings));
  return end ? `${start} – ${formatMinnesotaTime(end)}` : start;
}
/** The session's room, once the schedule is announced and it has a slot. */
const roomOf = (session: Session, content: LiveContent) =>
  hasSchedule(content) && session.startTime ? oneLine(session.room) : '';
const trackOf = (session: Session) =>
  session.track && session.track !== 'all' ? oneLine(session.track) : '';

/** A session's published speakers, in the order they were added to it. */
const speakersOf = (session: Session, { speakers }: LiveContent) =>
  Object.values<string>(session.speakers ?? {})
    .map((key) => speakers.find((speaker) => speaker.$key === key))
    .filter(Boolean);
const sessionsOf = (speaker: Speaker, content: LiveContent) =>
  inScheduleOrder(
    content.sessions.filter((session) =>
      Object.values(session.speakers ?? {}).includes(speaker.$key),
    ),
    content,
  );

/** By start time once the schedule is announced, with unscheduled sessions last; until then as given. */
function inScheduleOrder(sessions: Session[], content: LiveContent): Session[] {
  if (!hasSchedule(content)) return sessions;
  const order = (session: Session) => (session.startTime ? startOf(session) : Infinity);
  return [...sessions].sort((a, b) => order(a) - order(b));
}

/** "11:15 AM – 12:15 PM, Auditorium", from whichever of the two are public. */
const slot = (session: Session, content: LiveContent) =>
  [timeRange(session, content), roomOf(session, content)].filter(Boolean).join(', ');

const section = (heading: string, lines: string[]) =>
  lines.length ? [`## ${heading}`, '', ...lines, ''] : [];

/**
 * /llms.txt: what the event is, then links to the Markdown copy of every published session and
 * speaker, and to the pages that are switched on right now.
 */
export function llmsTxt(content: LiveContent, now = Date.now()): string {
  const { settings, speakers } = content;
  const page = (path: string) => (path ? `${environment.siteUrl}/${path}` : environment.siteUrl);
  const sessions = inScheduleOrder(content.sessions, content);

  const pages = [
    `- ${link('Home', page(''))}: The date, the venue, and what to expect`,
    ticketsOnSaleAt(settings.showRegister !== false, now) &&
      `- ${link('Tickets', page('tickets'))}: Buy a ticket`,
    hasSchedule(content) &&
      `- ${link('Schedule', page('schedule'))}: Every session by time and room`,
    speakers.length > 0 && `- ${link('Speakers', page('speakers'))}: Everyone speaking this year`,
    cfpStateAt(settings, now) === 'open' &&
      `- ${link('Call for speakers', page('speaker-cfp'))}: How to submit a session`,
    settings.showSponsor !== false &&
      `- ${link('Sponsors', page('sponsors'))}: How to sponsor the event`,
    `- ${link('Code of conduct', page('conduct'))}: What we expect of everyone who takes part`,
    `- ${link('Refunds', page('refunds'))}: The ticket refund policy`,
  ].filter(Boolean);

  const sessionLines = sessions.map((session) => {
    const track = trackOf(session);
    const details = [
      slot(session, content),
      track && `${track} track`,
      speakersOf(session, content)
        .map((speaker) => oneLine(speaker.name))
        .join(', '),
    ].filter(Boolean);
    return `- ${link(session.title, sessionMarkdownUrl(session))}${details.length ? `: ${details.join(' · ')}` : ''}`;
  });

  const speakerLines = speakers.map((speaker) => {
    const titles = sessionsOf(speaker, content).map((session) => `“${oneLine(session.title)}”`);
    const details = [
      oneLine(speaker.company),
      titles.length && `speaking on ${titles.join(' and ')}`,
    ].filter(Boolean);
    return `- ${link(speaker.name, speakerMarkdownUrl(speaker))}${details.length ? `: ${details.join(', ')}` : ''}`;
  });

  return [
    `# ${eventName}`,
    '',
    `> ${siteDescription()}`,
    '',
    `${eventName} is on ${eventDateWithYear()}, at ${environment.venueName}, ${environment.venueAddress}. ` +
      `It's run by GDG Twin Cities; questions go to ${environment.contactEmail}. ` +
      'Every time is Minneapolis (US Central) time.',
    '',
    ...section('Event', pages),
    ...section('Sessions', sessionLines),
    ...section('Speakers', speakerLines),
    ...section('Optional', [
      `- ${link('Past events', page('past'))}: DevFestMN since 2013`,
      `- ${link('Photo gallery', page('gallery'))}: Photos from past years`,
    ]),
  ].join('\n');
}

/** The Markdown copy of a session's page. */
export function sessionMarkdown(session: Session, content: LiveContent): string {
  const time = timeRange(session, content);
  const speakers = speakersOf(session, content);
  const facts = [
    time && `- Time: ${eventDateWithYear()}, ${time} (US Central)`,
    roomOf(session, content) && `- Room: ${roomOf(session, content)}`,
    trackOf(session) && `- Track: ${trackOf(session)}`,
    speakers.length &&
      `- ${speakers.length === 1 ? 'Speaker' : 'Speakers'}: ${speakers
        .map((speaker) => link(speaker.name, speakerMarkdownUrl(speaker)))
        .join(', ')}`,
    session.slidesUrl && `- Slides: ${session.slidesUrl}`,
    `- Page: ${sessionUrl(session)}`,
  ].filter(Boolean);
  return [
    `# ${oneLine(session.title)}`,
    '',
    `A session at ${eventName}, ${eventDateWithYear()}, at ${environment.venueName} in Minneapolis.`,
    '',
    ...facts,
    '',
    ...(oneLine(session.notes) ? [`Note: ${oneLine(session.notes)}`, ''] : []),
    ...(session.description?.trim() ? ['## Description', '', session.description.trim(), ''] : []),
  ].join('\n');
}

/** The Markdown copy of a speaker's page. */
export function speakerMarkdown(speaker: Speaker, content: LiveContent): string {
  const talks = sessionsOf(speaker, content).map((session) => {
    const when = slot(session, content);
    return `- ${link(session.title, sessionMarkdownUrl(session))}${when ? `: ${when}` : ''}`;
  });
  const facts = [
    oneLine(speaker.company) && `- Company: ${oneLine(speaker.company)}`,
    ...speakerLinks(speaker).map(({ network, url }) => `- ${network}: ${url}`),
    `- Page: ${speakerUrl(speaker)}`,
  ].filter(Boolean);
  return [
    `# ${oneLine(speaker.name)}`,
    '',
    `Speaking at ${eventName}, ${eventDateWithYear()}, at ${environment.venueName} in Minneapolis.`,
    '',
    ...facts,
    '',
    ...section(talks.length === 1 ? 'Talk' : 'Talks', talks),
    ...(speaker.bio?.trim() ? ['## About', '', speaker.bio.trim(), ''] : []),
  ].join('\n');
}
