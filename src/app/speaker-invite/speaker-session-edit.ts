import type { Session } from '../shared/data.service';
import { DEFAULT_TRAVEL_MINUTES, sessionEnd } from '../shared/event-data';
import { slidesUrl } from '../shared/slides';
import { blueskyHandle, mastodonAddress } from '../shared/speaker-links';
import type { UntypedJson } from '../shared/untyped-json';

/**
 * What an invited speaker may change on their own sessions. The time, room, length, track, notes and
 * who's presenting stay with the organizers, so the server only ever writes these fields.
 */
export const SESSION_LIMITS = { title: 150, description: 5000 } as const;

/** Fields a speaker may edit on their own profile. Publishing and promo codes stay with organizers. */
export const SPEAKER_EDITABLE = [
  'name',
  'bio',
  'company',
  'twitter',
  'imageUrl',
  'website',
  'linkedin',
  'bluesky',
  'mastodon',
] as const;

export const SPEAKER_LIMITS: Record<(typeof SPEAKER_EDITABLE)[number], number> = {
  name: 150,
  bio: 5000,
  company: 150,
  twitter: 150,
  imageUrl: 2048,
  website: 2048,
  linkedin: 2048,
  bluesky: 150,
  mastodon: 150,
};

/**
 * How long after a talk concludes before its title and the speaker's bio are locked (1 day). The lock
 * is a day out, so a talk's end here uses the default travel time rather than the admin setting: a
 * few minutes either way doesn't matter, and the browser and server agree without reading settings.
 */
export const POST_TALK_LOCK_MS = 24 * 60 * 60 * 1000;

/** Database keys of sessions, as pushed by the admin. */
export const SESSION_KEY = /^[A-Za-z0-9_-]{1,64}$/;

/** Whether the speaker is one of the session's presenters (its speakers map is id -> speaker key). */
export function presents(session: Session | null | undefined, speakerKey: string): boolean {
  return Object.values(session?.speakers ?? {}).includes(speakerKey);
}

/**
 * When a speaker may no longer edit this session's title: 1 day after the session concludes, or
 * null if the session has no scheduled end time.
 */
export function sessionTitleLockTime(
  session: Session | null | undefined,
  schedule: Session[],
): Date | null {
  if (!session) return null;
  const published = schedule.filter((item) => item.published);
  const end = sessionEnd(session, published.length ? published : schedule, DEFAULT_TRAVEL_MINUTES);
  return end ? new Date(end.getTime() + POST_TALK_LOCK_MS) : null;
}

/** Whether a speaker is prevented from modifying this session's title at `now`. */
export function isSessionTitleLocked(
  session: Session | null | undefined,
  schedule: Session[],
  now = Date.now(),
): boolean {
  const lockAt = sessionTitleLockTime(session, schedule);
  return lockAt !== null && now >= lockAt.getTime();
}

/**
 * When a speaker may no longer edit their bio: 1 day after their last talk concludes, or null if
 * they have no scheduled talks (or still have an unscheduled talk). If the speaker has published
 * sessions, leftover unpublished drafts are ignored so they don't keep the bio open indefinitely.
 */
export function speakerBioLockTime(
  speakerKey: string | null | undefined,
  schedule: Session[],
): Date | null {
  if (!speakerKey) return null;
  const theirs = schedule.filter((session) => presents(session, speakerKey));
  if (!theirs.length) return null;
  const published = schedule.filter((session) => session.published);
  const active = theirs.filter((session) => session.published);
  const relevant = active.length ? active : theirs;
  const endContext = published.length ? published : schedule;
  let latestEnd: number | null = null;
  for (const session of relevant) {
    const end = sessionEnd(session, endContext, DEFAULT_TRAVEL_MINUTES);
    if (!end) return null;
    latestEnd = latestEnd === null ? end.getTime() : Math.max(latestEnd, end.getTime());
  }
  return latestEnd === null ? null : new Date(latestEnd + POST_TALK_LOCK_MS);
}

/** Whether a speaker is prevented from modifying their bio at `now`. */
export function isSpeakerBioLocked(
  speakerKey: string | null | undefined,
  schedule: Session[],
  now = Date.now(),
): boolean {
  const lockAt = speakerBioLockTime(speakerKey, schedule);
  return lockAt !== null && now >= lockAt.getTime();
}

export interface SpeakerSessionUpdateOptions {
  /** Current saved title, used to detect whether a locked title was modified. */
  existingTitle?: string;
  /** Current saved slides link, used to detect whether a locked link was modified. */
  existingSlidesUrl?: string | null;
  /** True once the session's title and slides link are locked (1 day after the talk concludes). */
  titleLocked?: boolean;
}

/**
 * The fields to write for a speaker's edit of their session, or an error to show them. Anything other
 * than the title, description and slides link is ignored; the slides link is only written when it's
 * sent. When `titleLocked` is true, changing the title or slides link is rejected (`locked: true`)
 * while description-only updates remain allowed.
 */
export function speakerSessionUpdate(
  body: UntypedJson,
  options?: SpeakerSessionUpdateOptions,
):
  | { update: Partial<Pick<Session, 'title' | 'description' | 'slidesUrl'>> }
  | { error: string; locked?: true } {
  const description = typeof body?.description === 'string' ? body.description.trim() : '';
  if (description.length > SESSION_LIMITS.description) {
    return { error: `Please keep the description under ${SESSION_LIMITS.description} characters` };
  }
  if (options?.titleLocked) {
    const existingTitle = (options.existingTitle ?? '').trim();
    if (body && typeof body === 'object' && 'title' in body && body.title !== undefined) {
      const incomingTitle = typeof body.title === 'string' ? body.title.trim() : '';
      if (incomingTitle !== existingTitle) {
        return {
          error: "The session title can't be changed more than a day after the talk ends.",
          locked: true,
        };
      }
    }
    if (body && typeof body === 'object' && 'slidesUrl' in body) {
      const incoming = slidesUrl(body.slidesUrl);
      const existing = slidesUrl(options.existingSlidesUrl);
      if ('error' in incoming || 'error' in existing || incoming.url !== existing.url) {
        return {
          error: "The slides link can't be changed more than a day after the talk ends.",
          locked: true,
        };
      }
    }
    // Omit title and slides so the database PATCH leaves them untouched.
    return { update: { description: description || null } };
  }
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  if (!title) {
    return { error: 'Your session needs a title' };
  }
  if (title.length > SESSION_LIMITS.title) {
    return { error: `Please keep the title under ${SESSION_LIMITS.title} characters` };
  }
  // null clears the field in the database.
  const update = { title, description: description || null };
  // The slides link is only written when it's sent, so older pages don't clear it.
  if (!body || typeof body !== 'object' || !('slidesUrl' in body)) {
    return { update };
  }
  const slides = slidesUrl(body.slidesUrl);
  if ('error' in slides) {
    return slides;
  }
  return { update: { ...update, slidesUrl: slides.url } };
}

export interface SpeakerProfileUpdateOptions {
  /** Current saved bio, used to detect whether a locked bio was modified. */
  existingBio?: string;
  /** True once the speaker's bio is locked (1 day after their last talk concludes). */
  bioLocked?: boolean;
}

export type SpeakerProfileFields = Partial<
  Record<(typeof SPEAKER_EDITABLE)[number], string | null>
>;

/**
 * The fields to write for a speaker's edit of their own profile, or an error to show them.
 * Anything outside `SPEAKER_EDITABLE` is ignored. When `bioLocked` is true, changing the bio is
 * rejected (`locked: true`) while updates to other profile fields remain allowed.
 */
export function speakerProfileUpdate(
  body: UntypedJson,
  options?: SpeakerProfileUpdateOptions,
): { update: SpeakerProfileFields } | { error: string; locked?: true } {
  if (!body || typeof body !== 'object') {
    return { error: 'Your profile needs a name' };
  }
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) {
    return { error: 'Your profile needs a name' };
  }
  if (name.length > SPEAKER_LIMITS.name) {
    return { error: `Please keep your name under ${SPEAKER_LIMITS.name} characters` };
  }

  const update: SpeakerProfileFields = { name };

  if (options?.bioLocked) {
    const existingBio = (options.existingBio ?? '').trim();
    if ('bio' in body && body.bio !== undefined) {
      const incomingBio = typeof body.bio === 'string' ? body.bio.trim() : '';
      if (incomingBio !== existingBio) {
        return {
          error: "Your bio can't be changed more than a day after your talk ends.",
          locked: true,
        };
      }
    }
  } else {
    const bio = typeof body.bio === 'string' ? body.bio.trim() : '';
    if (bio.length > SPEAKER_LIMITS.bio) {
      return { error: `Please keep your bio under ${SPEAKER_LIMITS.bio} characters` };
    }
    update.bio = bio || null;
  }

  for (const field of ['company', 'imageUrl', 'website', 'linkedin'] as const) {
    const value = typeof body[field] === 'string' ? body[field].trim() : '';
    if (value.length > SPEAKER_LIMITS[field]) {
      return { error: `Please keep ${field} under ${SPEAKER_LIMITS[field]} characters` };
    }
    update[field] = value || null;
  }

  const rawTwitter = typeof body.twitter === 'string' ? body.twitter.trim().replace(/^@/, '') : '';
  if (rawTwitter.length > SPEAKER_LIMITS.twitter) {
    return { error: `Please keep twitter under ${SPEAKER_LIMITS.twitter} characters` };
  }
  update.twitter = rawTwitter || null;

  const bluesky = typeof body.bluesky === 'string' ? (blueskyHandle(body.bluesky) ?? '') : '';
  if (bluesky.length > SPEAKER_LIMITS.bluesky) {
    return { error: `Please keep bluesky under ${SPEAKER_LIMITS.bluesky} characters` };
  }
  update.bluesky = bluesky || null;

  const mastodon = typeof body.mastodon === 'string' ? (mastodonAddress(body.mastodon) ?? '') : '';
  if (mastodon.length > SPEAKER_LIMITS.mastodon) {
    return { error: `Please keep mastodon under ${SPEAKER_LIMITS.mastodon} characters` };
  }
  update.mastodon = mastodon || null;

  return { update };
}

/**
 * The title of the session created for a newly invited speaker, until they write their own. Also used
 * by scripts/publish-flag.mts.
 */
export function placeholderSessionTitle(name: string) {
  return `${name.trim()}'s session`;
}
