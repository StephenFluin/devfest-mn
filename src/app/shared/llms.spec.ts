import type { Session, Speaker } from './data.service';
import { liveContent, llmsTxt, sessionMarkdown, speakerMarkdown } from './llms';
import { environment } from '../../environments/environment';
import { eventDate, eventDateWithYear, useEventDate, usualEventDate } from './event-date';

useEventDate(usualEventDate(environment.year));
afterAll(() => useEventDate(undefined));

const speakers: Record<string, Speaker> = {
  jane: {
    name: 'Jane Doe',
    company: 'Acme',
    bio: 'Builds **agents**.',
    website: 'https://jane.example',
    promoCode: 'JANE-DOE',
    published: true,
  },
  draft: { name: 'Draft Speaker', published: false },
  nameless: { published: true },
};
const schedule: Record<string, Session> = {
  talk: {
    title: 'Agents [in] production',
    description: 'What we **learned**.',
    track: 'Agents',
    room: 'Auditorium',
    startTime: `${eventDate()}T10:00:00-06:00`,
    speakers: { a: 'jane', b: 'draft' },
    adminNotes: 'Needs a second mic',
    published: true,
  },
  lunch: {
    title: 'Lunch',
    track: 'all',
    room: 'Atrium',
    startTime: `${eventDate()}T11:00:00-06:00`,
    published: true,
  },
  hidden: {
    title: 'Secret talk',
    startTime: `${eventDate()}T09:00:00-06:00`,
    speakers: { a: 'jane' },
    published: false,
  },
  untitled: { published: true },
};
const before = new Date(`${environment.year}-11-01T12:00:00-06:00`).getTime();
const announced = liveContent(schedule, speakers, { showSchedule: true });
const unannounced = liveContent(schedule, speakers, {});

describe('liveContent', () => {
  it('keeps only published speakers with a name and published sessions with a title', () => {
    expect(announced.speakers.map((speaker) => speaker.$key)).toEqual(['jane']);
    expect(announced.sessions.map((session) => session.$key)).toEqual(['talk', 'lunch']);
  });

  it('copes with an empty database', () => {
    expect(liveContent(null, null, null)).toEqual({ sessions: [], speakers: [], settings: {} });
  });
});

describe('llmsTxt', () => {
  it('links the Markdown copy of each published session and speaker', () => {
    const text = llmsTxt(announced, before);
    expect(text.startsWith(`# DevFestMN ${environment.year}\n\n> `)).toBe(true);
    expect(text).toContain(
      `- [Agents \\[in\\] production](${environment.siteUrl}/schedule/talk/agents-in-production.md): 10 AM – 11 AM, Auditorium · Agents track · Jane Doe`,
    );
    expect(text).toContain(
      `- [Lunch](${environment.siteUrl}/schedule/lunch/lunch.md): 11 AM – 12 PM`,
    );
    expect(text).toContain(
      `- [Jane Doe](${environment.siteUrl}/speakers/jane/jane-doe.md): Acme, speaking on “Agents [in] production”`,
    );
  });

  it('leaves out anything unpublished', () => {
    const text = llmsTxt(announced, before);
    expect(text).not.toContain('Secret talk');
    expect(text).not.toContain('Draft Speaker');
    expect(text).not.toContain('second mic');
    expect(text).not.toContain('JANE-DOE');
  });

  it('lists sessions in schedule order once the schedule is announced', () => {
    const early = {
      ...schedule,
      lunch: { ...schedule['lunch'], startTime: `${eventDate()}T08:00` },
    };
    const text = llmsTxt(liveContent(early, speakers, { showSchedule: true }), before);
    expect(text.indexOf('[Lunch]')).toBeLessThan(text.indexOf('[Agents'));
  });

  it('leaves out times, rooms and the schedule page until the schedule is announced', () => {
    const text = llmsTxt(unannounced, before);
    expect(text).toContain(
      `- [Agents \\[in\\] production](${environment.siteUrl}/schedule/talk/agents-in-production.md): Agents track · Jane Doe`,
    );
    expect(text).not.toContain('10 AM');
    expect(text).not.toContain('Auditorium');
    expect(text).not.toContain(`${environment.siteUrl}/schedule)`);
    expect(llmsTxt(announced, before)).toContain(`(${environment.siteUrl}/schedule)`);
  });

  it('links only the pages that are switched on', () => {
    const on = llmsTxt(liveContent({}, {}, { cfpCloses: `${environment.year}-11-15` }), before);
    expect(on).toContain(`(${environment.siteUrl}/tickets)`);
    expect(on).toContain(`(${environment.siteUrl}/sponsors)`);
    expect(on).toContain(`(${environment.siteUrl}/speaker-cfp)`);
    // With nothing published there's no speakers page, and no empty sections.
    expect(on).not.toContain(`(${environment.siteUrl}/speakers)`);
    expect(on).not.toContain('## Sessions');
    expect(on).not.toContain('## Speakers');

    const off = llmsTxt(
      liveContent(
        {},
        {},
        { showRegister: false, showSponsor: false, cfpCloses: `${environment.year}-10-01` },
      ),
      before,
    );
    expect(off).not.toContain('/tickets)');
    expect(off).not.toContain('/sponsors)');
    expect(off).not.toContain('/speaker-cfp)');
  });

  it('stops offering tickets after the event day', () => {
    const after = new Date(`${environment.year}-12-31T12:00:00-06:00`).getTime();
    expect(llmsTxt(announced, after)).not.toContain('/tickets)');
  });
});

describe('sessionMarkdown', () => {
  const talk = announced.sessions.find((session) => session.$key === 'talk');

  it('gives the time, room, published speakers and description', () => {
    const text = sessionMarkdown(talk, announced);
    expect(text.startsWith('# Agents [in] production\n')).toBe(true);
    expect(text).toContain(`- Time: ${eventDateWithYear()}, 10 AM – 11 AM (US Central)`);
    expect(text).toContain('- Room: Auditorium');
    expect(text).toContain('- Track: Agents');
    expect(text).toContain(
      `- Speaker: [Jane Doe](${environment.siteUrl}/speakers/jane/jane-doe.md)`,
    );
    expect(text).toContain(`- Page: ${environment.siteUrl}/schedule/talk/agents-in-production`);
    expect(text).toContain('## Description\n\nWhat we **learned**.');
    expect(text).not.toContain('Draft Speaker');
    expect(text).not.toContain('second mic');
  });

  it('leaves out the time and room until the schedule is announced', () => {
    const text = sessionMarkdown(talk, unannounced);
    expect(text).not.toContain('- Time');
    expect(text).not.toContain('- Room');
  });
});

describe('speakerMarkdown', () => {
  it('gives the company, links, published talks and bio', () => {
    const text = speakerMarkdown(announced.speakers[0], announced);
    expect(text.startsWith('# Jane Doe\n')).toBe(true);
    expect(text).toContain('- Company: Acme');
    expect(text).toContain('- Website: https://jane.example');
    expect(text).toContain(
      `## Talk\n\n- [Agents \\[in\\] production](${environment.siteUrl}/schedule/talk/agents-in-production.md): 10 AM – 11 AM, Auditorium`,
    );
    expect(text).toContain('## About\n\nBuilds **agents**.');
    expect(text).not.toContain('Secret talk');
    expect(text).not.toContain('JANE-DOE');
  });
});
