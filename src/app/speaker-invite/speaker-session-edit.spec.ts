import type { Session } from '../shared/data.service';
import {
  isSessionTitleLocked,
  isSpeakerBioLocked,
  placeholderSessionTitle,
  POST_TALK_LOCK_MS,
  presents,
  SESSION_KEY,
  SESSION_LIMITS,
  sessionTitleLockTime,
  SPEAKER_LIMITS,
  speakerBioLockTime,
  speakerProfileUpdate,
  speakerSessionUpdate,
} from './speaker-session-edit';

describe('speakerSessionUpdate', () => {
  it('trims the title and description', () => {
    expect(speakerSessionUpdate({ title: '  My talk ', description: ' About things. \n' })).toEqual(
      { update: { title: 'My talk', description: 'About things.' } },
    );
  });

  it('clears an empty description with null, which removes it from the database', () => {
    expect(speakerSessionUpdate({ title: 'My talk', description: '   ' })).toEqual({
      update: { title: 'My talk', description: null },
    });
    expect(speakerSessionUpdate({ title: 'My talk' })).toEqual({
      update: { title: 'My talk', description: null },
    });
  });

  it('only ever returns the title and description, whatever else is sent', () => {
    const result = speakerSessionUpdate({
      title: 'My talk',
      description: 'About things.',
      room: 'Auditorium',
      startTime: '2026-12-05T09:00-06:00',
      published: true,
      speakers: { a: 'someone-else' },
    });
    expect(result).toEqual({ update: { title: 'My talk', description: 'About things.' } });
  });

  it('requires a title', () => {
    for (const body of [{}, null, { title: '   ' }, { title: 42 }, 'My talk']) {
      expect(speakerSessionUpdate(body)).toEqual({ error: 'Your session needs a title' });
    }
  });

  it('allows a title and description up to their limits, and no longer', () => {
    const title = 'a'.repeat(SESSION_LIMITS.title);
    const description = 'b'.repeat(SESSION_LIMITS.description);
    expect(speakerSessionUpdate({ title, description })).toEqual({
      update: { title, description },
    });
    expect(speakerSessionUpdate({ title: `${title}a`, description })).toHaveProperty('error');
    expect(speakerSessionUpdate({ title, description: `${description}b` })).toHaveProperty('error');
  });

  describe('when the title is locked', () => {
    const locked = { existingTitle: 'Original title', titleLocked: true };

    it('rejects a changed title with locked: true', () => {
      expect(
        speakerSessionUpdate({ title: 'New title', description: 'Slides added.' }, locked),
      ).toEqual({
        error: "The session title can't be changed more than a day after the talk ends.",
        locked: true,
      });
    });

    it('allows description updates when title is omitted or unchanged', () => {
      expect(
        speakerSessionUpdate({ description: '  Slides: https://example.com  ' }, locked),
      ).toEqual({ update: { description: 'Slides: https://example.com' } });
      expect(
        speakerSessionUpdate({ title: '  Original title ', description: 'Updated' }, locked),
      ).toEqual({ update: { description: 'Updated' } });
    });

    it('still enforces the description length limit', () => {
      expect(
        speakerSessionUpdate({ description: 'b'.repeat(SESSION_LIMITS.description + 1) }, locked),
      ).toHaveProperty('error');
    });
  });
});

describe('speakerProfileUpdate', () => {
  it('trims, normalizes links, and ignores non-editable fields', () => {
    expect(
      speakerProfileUpdate({
        name: '  Jane Doe ',
        bio: '  Builds things.  ',
        company: '  Acme ',
        twitter: ' @janedoe ',
        bluesky: 'https://bsky.app/profile/jane.bsky.social',
        mastodon: 'https://mastodon.social/@jane',
        website: '  https://jane.dev ',
        linkedin: '',
        imageUrl: '   ',
        published: true,
        promoCode: 'FREE100',
      }),
    ).toEqual({
      update: {
        name: 'Jane Doe',
        bio: 'Builds things.',
        company: 'Acme',
        twitter: 'janedoe',
        bluesky: 'jane.bsky.social',
        mastodon: '@jane@mastodon.social',
        website: 'https://jane.dev',
        linkedin: null,
        imageUrl: null,
      },
    });
  });

  it('requires a name and enforces field limits', () => {
    expect(speakerProfileUpdate({})).toEqual({ error: 'Your profile needs a name' });
    expect(speakerProfileUpdate({ name: '   ' })).toEqual({ error: 'Your profile needs a name' });
    expect(speakerProfileUpdate({ name: 'a'.repeat(SPEAKER_LIMITS.name + 1) })).toHaveProperty(
      'error',
    );
    expect(
      speakerProfileUpdate({ name: 'Jane', bio: 'b'.repeat(SPEAKER_LIMITS.bio + 1) }),
    ).toHaveProperty('error');
  });

  describe('when the bio is locked', () => {
    const locked = { existingBio: 'Original bio', bioLocked: true };

    it('rejects a changed bio with locked: true', () => {
      expect(speakerProfileUpdate({ name: 'Jane Doe', bio: 'Rewritten bio' }, locked)).toEqual({
        error: "Your bio can't be changed more than a day after your talk ends.",
        locked: true,
      });
    });

    it('rejects clearing a locked bio', () => {
      expect(speakerProfileUpdate({ name: 'Jane Doe', bio: '' }, locked)).toEqual({
        error: "Your bio can't be changed more than a day after your talk ends.",
        locked: true,
      });
    });

    it('allows editing other fields when bio is omitted or unchanged', () => {
      const omitted = speakerProfileUpdate({ name: 'Jane Doe', company: 'NewCo' }, locked);
      expect(omitted).toEqual({
        update: {
          name: 'Jane Doe',
          company: 'NewCo',
          imageUrl: null,
          website: null,
          linkedin: null,
          twitter: null,
          bluesky: null,
          mastodon: null,
        },
      });
      expect('bio' in ('update' in omitted ? omitted.update : {})).toBe(false);

      const unchanged = speakerProfileUpdate(
        { name: 'Jane Doe', bio: '  Original bio ', company: 'NewCo' },
        locked,
      );
      expect('update' in unchanged && 'bio' in unchanged.update).toBe(false);
    });
  });
});

describe('post-talk lock timing', () => {
  const at = (time: string) => `2026-12-05T${time}-06:00`;
  const ms = (iso: string) => new Date(iso).getTime();
  const talk = (
    $key: string,
    time: string | undefined,
    speaker: string,
    more: Partial<Session> = {},
  ): Session => ({
    $key,
    title: $key,
    room: 'Auditorium',
    startTime: time && at(time),
    published: true,
    speakers: { a: speaker },
    ...more,
  });

  describe('sessionTitleLockTime / isSessionTitleLocked', () => {
    it('locks exactly 1 day after a 1-hour talk concludes', () => {
      const session = talk('solo', '10:00', 'jane');
      const end = ms(at('11:00'));
      expect(sessionTitleLockTime(session, [session])?.getTime()).toBe(end + POST_TALK_LOCK_MS);
      expect(isSessionTitleLocked(session, [session], end + POST_TALK_LOCK_MS - 1)).toBe(false);
      expect(isSessionTitleLocked(session, [session], end + POST_TALK_LOCK_MS)).toBe(true);
    });

    it('accounts for back-to-back travel time and multi-block sessions', () => {
      const first = talk('first', '09:15', 'jane');
      const next = talk('next', '09:55', 'other');
      // Ends at 09:50 (5 min before next talk)
      expect(sessionTitleLockTime(first, [first, next])?.toISOString()).toBe(
        new Date('2026-12-06T09:50:00-06:00').toISOString(),
      );

      const workshop = talk('workshop', '13:00', 'jane', { blocks: 2 });
      expect(sessionTitleLockTime(workshop, [workshop])?.toISOString()).toBe(
        new Date('2026-12-06T15:00:00-06:00').toISOString(),
      );
    });

    it('never locks a session without a valid start time', () => {
      const unscheduled = talk('unscheduled', undefined, 'jane');
      expect(sessionTitleLockTime(unscheduled, [unscheduled])).toBeNull();
      expect(isSessionTitleLocked(unscheduled, [unscheduled], ms('2027-01-01T00:00:00Z'))).toBe(
        false,
      );
    });
  });

  describe('speakerBioLockTime / isSpeakerBioLocked', () => {
    it('locks 1 day after the speaker’s last talk concludes', () => {
      const morning = talk('morning', '09:00', 'jane');
      const afternoon = talk('afternoon', '15:00', 'jane');
      const schedule = [morning, afternoon];

      // 1 day after morning talk (10:00), afternoon talk (ended 16:00) is still within 1 day
      expect(isSpeakerBioLocked('jane', schedule, ms('2026-12-06T12:00:00-06:00'))).toBe(false);
      // Exactly 1 day after afternoon talk ended (16:00)
      expect(speakerBioLockTime('jane', schedule)?.toISOString()).toBe(
        new Date('2026-12-06T16:00:00-06:00').toISOString(),
      );
      expect(isSpeakerBioLocked('jane', schedule, ms('2026-12-06T16:00:00-06:00'))).toBe(true);
    });

    it('stays unlocked when the speaker has no talks or an unscheduled published talk', () => {
      expect(isSpeakerBioLocked('jane', [], ms('2027-01-01T00:00:00Z'))).toBe(false);

      const scheduled = talk('s1', '10:00', 'jane');
      const unscheduled = talk('s2', undefined, 'jane');
      expect(speakerBioLockTime('jane', [scheduled, unscheduled])).toBeNull();
      expect(isSpeakerBioLocked('jane', [scheduled, unscheduled], ms('2027-01-01T00:00:00Z'))).toBe(
        false,
      );
    });

    it('ignores leftover unpublished drafts when the speaker has a published talk', () => {
      const published = talk('s1', '10:00', 'jane');
      const draft = talk('draft', undefined, 'jane', { published: false });
      expect(speakerBioLockTime('jane', [published, draft])?.toISOString()).toBe(
        new Date('2026-12-06T11:00:00-06:00').toISOString(),
      );
    });
  });
});

describe('speakerSessionUpdate slides', () => {
  const talk = { title: 'My talk', description: 'About things.' };

  it('saves a slides link before the talk locks', () => {
    expect(speakerSessionUpdate({ ...talk, slidesUrl: ' https://example.com/deck ' })).toEqual({
      update: { ...talk, slidesUrl: 'https://example.com/deck' },
    });
  });

  it('clears the link with null when it is sent empty', () => {
    expect(speakerSessionUpdate({ ...talk, slidesUrl: '' })).toEqual({
      update: { ...talk, slidesUrl: null },
    });
  });

  it("leaves the link alone when it isn't sent", () => {
    expect(speakerSessionUpdate(talk)).toEqual({ update: talk });
  });

  it('refuses a link that is not a web address', () => {
    expect(speakerSessionUpdate({ ...talk, slidesUrl: 'javascript:alert(1)' })).toHaveProperty(
      'error',
    );
  });

  describe('a day after the talk ends', () => {
    const locked = {
      titleLocked: true,
      existingTitle: 'My talk',
      existingSlidesUrl: 'https://example.com/deck',
    };

    it('refuses a changed or cleared slides link', () => {
      for (const slidesUrl of ['https://example.com/other', '', null]) {
        expect(speakerSessionUpdate({ ...talk, slidesUrl }, locked)).toEqual({
          error: "The slides link can't be changed more than a day after the talk ends.",
          locked: true,
        });
      }
    });

    it('allows the unchanged link, and leaves it untouched', () => {
      expect(
        speakerSessionUpdate({ ...talk, slidesUrl: ' https://example.com/deck ' }, locked),
      ).toEqual({ update: { description: talk.description } });
      expect(speakerSessionUpdate({ description: 'New.' }, locked)).toEqual({
        update: { description: 'New.' },
      });
    });
  });
});

describe('presents', () => {
  const session = { speakers: { '-pushId1': 'speaker-a', '-pushId2': 'speaker-b' } };

  it("finds a speaker among the session's presenters", () => {
    expect(presents(session, 'speaker-b')).toBe(true);
    expect(presents(session, 'speaker-c')).toBe(false);
  });

  it("doesn't mistake the map's ids for speakers", () => {
    expect(presents(session, '-pushId1')).toBe(false);
  });

  it('is false for a session with no speakers, or no session', () => {
    expect(presents({}, 'speaker-a')).toBe(false);
    expect(presents(null, 'speaker-a')).toBe(false);
    expect(presents(undefined, 'speaker-a')).toBe(false);
  });
});

describe('placeholderSessionTitle', () => {
  it('names the session after the speaker until they write their own title', () => {
    expect(placeholderSessionTitle('  Jane Doe ')).toBe("Jane Doe's session");
  });
});

describe('SESSION_KEY', () => {
  it('accepts database push ids and nothing that could reach another path', () => {
    expect(SESSION_KEY.test('-P66g8biGrgWeKkki1uh')).toBe(true);
    expect(SESSION_KEY.test('')).toBe(false);
    expect(SESSION_KEY.test('a/b')).toBe(false);
    expect(SESSION_KEY.test('a.json')).toBe(false);
    expect(SESSION_KEY.test('a'.repeat(65))).toBe(false);
  });
});
