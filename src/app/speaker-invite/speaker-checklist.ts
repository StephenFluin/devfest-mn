import type { Session, Speaker, SpeakerInvite } from '../shared/data.service';
import { withOffset } from '../shared/event-data';
import { placeholderSessionTitle } from './speaker-session-edit';

/**
 * The speaker checklist: what a speaker still needs to provide for their profile and each of their
 * sessions. The speaker's own page, the admin speaker editor, and the admin's Speakers and Sessions pages
 * all use these rules, so a speaker and an organizer never disagree about what's missing. Items are
 * worked out from saved data only.
 */

/**
 * A speaker's time confirmation for one session, stored at timeConfirmations/<session>/<speaker>.
 * It records the slot they agreed to, so it stops counting once an organizer changes the session's
 * start time, room or length (see docs/adr/0002-time-confirmation-records-the-slot.md).
 */
export interface TimeConfirmation {
  startTime: string;
  room: string;
  blocks: number;
  /** Server time (ms) it was confirmed. */
  at: number;
  /** Confirmed by the speaker from their speaker link, or by an organizer for them. */
  via: 'speaker' | 'admin';
}

/** Every time confirmation, by session key, then speaker key. */
export type TimeConfirmations = Record<string, Record<string, TimeConfirmation>>;

/** Required items count against Ready; later items are shown but don't, yet. */
export type ChecklistKind = 'required' | 'later';

export interface ChecklistItem {
  /** Unique on the page, e.g. "bio" or "title-<session key>"; the field it points at uses it too. */
  id: string;
  /** What it is, as the speaker's checklist names it, e.g. "Bio". */
  label: string;
  /** What's left to do, as organizers read it, e.g. "Write a bio". */
  todo: string;
  done: boolean;
  kind: ChecklistKind;
  /** A short note under the item, e.g. why it's not done. */
  hint?: string;
}

/** Where one presenter stands on confirming a session's time. */
export type ConfirmationState = 'confirmed' | 'changed' | 'missing';

export interface SessionChecklist {
  session: Session;
  /** Required items first, then the time confirmation if it's due; later items are in `later`. */
  items: ChecklistItem[];
  later: ChecklistItem[];
  /** Whether the session is ready for a time confirmation (see timeConfirmationDue). */
  confirmationDue: boolean;
  /** This speaker's confirmation state, when one is due. */
  confirmation?: ConfirmationState;
  /** The other presenters' confirmation states, when one is due. */
  coPresenters: { key: string; name: string; state: ConfirmationState }[];
}

export interface SpeakerChecklist {
  profile: ChecklistItem[];
  sessions: SessionChecklist[];
  /** Required items, done or not, across the profile and every session. */
  required: ChecklistItem[];
  /** Required items not yet done, in page order. */
  open: ChecklistItem[];
  done: number;
  total: number;
  /** Every required item is done. */
  ready: boolean;
}

export interface ChecklistContext {
  /** Whether the schedule has been announced (Site settings). */
  showSchedule: boolean;
  /** Every time confirmation. */
  confirmations: TimeConfirmations;
  /** A speaker's name by key, for co-presenters and placeholder titles. */
  nameOf: (speakerKey: string) => string | undefined;
}

const LINK_FIELDS = ['website', 'linkedin', 'twitter', 'bluesky', 'mastodon'] as const;

const filled = (value: string | null | undefined) => !!value?.trim();

/** Older sessions saved their length as text ("2"). */
const lengthOf = (session: Pick<Session, 'blocks'>) => Number(session.blocks || 1);

/** A start time as an instant, since older sessions were saved without a time zone. */
const instant = (startTime: string | undefined) =>
  startTime ? new Date(withOffset(startTime)).getTime() : NaN;

/** The keys of a session's presenters (its speakers map is id -> speaker key). */
export function presenters(session: Session): string[] {
  return Object.values(session.speakers ?? {}).filter(Boolean);
}

/** A session's title is written: not empty, and not any presenter's placeholder title. */
export function titleDone(session: Session, nameOf: (key: string) => string | undefined) {
  const title = session.title?.trim();
  if (!title) return false;
  return !presenters(session).some((key) => {
    const name = nameOf(key);
    return !!name && title === placeholderSessionTitle(name);
  });
}

export function descriptionDone(session: Session) {
  return filled(session.description);
}

/**
 * Whether a session's presenters should confirm its time: the schedule is shown, and the session is
 * published, with a start time and a room. Before that its time may still change, or not be public.
 */
export function timeConfirmationDue(session: Session, showSchedule: boolean) {
  return showSchedule && !!session.published && !!session.startTime && !!session.room;
}

/**
 * Whether a confirmation still holds: the session's start time, room and length are what was
 * confirmed. The end time isn't compared, so a change of travel time doesn't undo it.
 */
export function confirmationMatches(
  confirmation: Pick<TimeConfirmation, 'startTime' | 'room' | 'blocks'> | undefined,
  session: Session,
) {
  if (!confirmation) return false;
  const confirmed = instant(confirmation.startTime);
  return (
    !Number.isNaN(confirmed) &&
    confirmed === instant(session.startTime) &&
    confirmation.room === session.room &&
    Number(confirmation.blocks) === lengthOf(session)
  );
}

/** The slot a confirmation records, from the session as it is now. */
export function slotOf(session: Session): Pick<TimeConfirmation, 'startTime' | 'room' | 'blocks'> {
  return { startTime: session.startTime, room: session.room, blocks: lengthOf(session) };
}

/** Where one presenter stands on confirming a session's time. */
export function confirmationState(
  session: Session,
  speakerKey: string,
  confirmations: TimeConfirmations,
): ConfirmationState {
  const confirmation = confirmations?.[session.$key]?.[speakerKey];
  if (!confirmation) return 'missing';
  return confirmationMatches(confirmation, session) ? 'confirmed' : 'changed';
}

/** The profile items, in the order the form asks for them. */
function profileItems(speaker: Speaker): ChecklistItem[] {
  return [
    {
      id: 'photo',
      label: 'Headshot',
      todo: 'Add a headshot',
      done: filled(speaker.imageUrl),
      kind: 'required',
    },
    {
      id: 'name',
      label: 'Name',
      todo: 'Add a name',
      done: filled(speaker.name),
      kind: 'required',
    },
    { id: 'bio', label: 'Bio', todo: 'Write a bio', done: filled(speaker.bio), kind: 'required' },
    {
      id: 'links',
      label: 'Where people can find you',
      todo: 'Add a link',
      done: LINK_FIELDS.some((field) => filled(speaker[field])),
      kind: 'required',
      hint: 'At least one: website, LinkedIn, X, Bluesky or Mastodon',
    },
  ];
}

function sessionChecklist(
  session: Session,
  speakerKey: string,
  context: ChecklistContext,
): SessionChecklist {
  const key = session.$key;
  const items: ChecklistItem[] = [
    {
      id: `title-${key}`,
      label: 'Title',
      todo: 'Write a title',
      done: titleDone(session, context.nameOf),
      kind: 'required',
    },
    {
      id: `description-${key}`,
      label: 'Description',
      todo: 'Write a description',
      done: descriptionDone(session),
      kind: 'required',
    },
  ];
  const confirmationDue = timeConfirmationDue(session, context.showSchedule);
  let confirmation: ConfirmationState | undefined;
  let coPresenters: SessionChecklist['coPresenters'] = [];
  if (confirmationDue) {
    confirmation = confirmationState(session, speakerKey, context.confirmations);
    items.push({
      id: `time-${key}`,
      label: 'Time slot',
      todo: confirmation === 'changed' ? 'Confirm new time' : 'Confirm time',
      done: confirmation === 'confirmed',
      kind: 'required',
      hint: confirmation === 'changed' ? 'Your time changed since you confirmed it.' : undefined,
    });
    coPresenters = presenters(session)
      .filter((other) => other !== speakerKey)
      .map((other) => ({
        key: other,
        name: context.nameOf(other) || 'Your co-presenter',
        state: confirmationState(session, other, context.confirmations),
      }));
  }
  const later: ChecklistItem[] = [
    {
      id: `slides-${key}`,
      label: 'Slides link',
      todo: 'Add slides link',
      done: filled(session.slidesUrl),
      kind: 'later',
      hint: 'Add it before or right after your talk',
    },
  ];
  return { session, items, later, confirmationDue, confirmation, coPresenters };
}

/** The speaker's whole checklist, from their saved profile and the sessions they present. */
export function speakerChecklist(
  speaker: Speaker,
  sessions: Session[],
  context: ChecklistContext,
): SpeakerChecklist {
  const profile = profileItems(speaker);
  const sessionLists = sessions.map((session) => sessionChecklist(session, speaker.$key, context));
  const required = [...profile, ...sessionLists.flatMap((list) => list.items)].filter(
    (item) => item.kind === 'required',
  );
  const open = required.filter((item) => !item.done);
  return {
    profile,
    sessions: sessionLists,
    required,
    open,
    done: required.length - open.length,
    total: required.length,
    ready: open.length === 0,
  };
}

/**
 * What organizers still owe a speaker: publishing them, and getting them their speaker link. Pass
 * the speaker's invite, or undefined if they have none.
 */
export function organizerTodos(speaker: Speaker, invite: SpeakerInvite | undefined): string[] {
  const todos: string[] = [];
  if (!invite) todos.push('Create speaker link');
  else if (!invite.emailedAt) todos.push('Email speaker link');
  if (!speaker.published) todos.push('Publish speaker');
  return todos;
}
