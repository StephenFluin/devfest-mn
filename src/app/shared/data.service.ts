import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
  ref,
  query,
  orderByChild,
  push,
  update,
  remove,
  set,
  get,
  equalTo,
  runTransaction,
  serverTimestamp,
} from 'firebase/database';
import { environment } from '../../environments/environment';
import { DATABASE, listResource, objectResource } from '../realtime-data/firebase';
import { AuthService } from '../realtime-data/auth.service';
import { createSpeakerPromoCode } from '../speaker-invite/invite-email';
import { placeholderSessionTitle } from '../speaker-invite/speaker-session-edit';
import { slotOf, TimeConfirmations } from '../speaker-invite/speaker-checklist';
import type { EditLogEntry, EditLogPath } from './edit-log';
import { useEventDate } from './event-date';
import { formatMinnesotaTime, travelMinutes } from './event-data';
import { withRenderedMarkdown } from './markdown';

export interface Session {
  $key?: string;
  room?: string;
  startTime?: string;
  title?: string;
  description?: string;
  track?: string;
  /** Speaker keys. Firebase may return this map as a sparse array. */
  speakers?: Record<string, string>;
  blocks?: number;
  /**
   * The description rendered to HTML when it was saved (see save). Left for Angular to sanitize
   * when bound to [innerHTML].
   */
  renderedDescription?: string | null;
  notes?: string;
  /**
   * Where the session's slides are: a file an admin uploaded, or a link to them elsewhere. Speakers
   * can set it until a day after the talk ends (see shared/slides.ts).
   */
  slidesUrl?: string | null;
  /** Shown on the public site. Speakers' sessions start unpublished, so organizers can review them. */
  published?: boolean;
  /** Only in the session editor; stored separately at adminNotes/<session>. */
  adminNotes?: string;
  /** Server time (ms) of the last save in the admin. */
  updatedAt?: number;
}

/**
 * Whether a session runs across every column of the schedule (breaks, registration, keynotes).
 * Its room is only where it happens, so it can be any place, listed in Rooms or not.
 */
export const spansSchedule = (session: Session) =>
  session.track === 'all' || session.track === 'Keynote';

export interface Speaker {
  $key?: string;
  name?: string;
  bio?: string;
  /**
   * The bio rendered to HTML when it was saved (see save). Left for Angular to sanitize when bound
   * to [innerHTML].
   */
  renderedBio?: string | null;
  published?: boolean;
  company?: string;
  twitter?: string;
  imageUrl?: string;
  website?: string;
  /** Full LinkedIn profile URL. */
  linkedin?: string;
  /** Bluesky handle, e.g. "you.bsky.social" (see shared/speaker-links). */
  bluesky?: string;
  /** Mastodon address, e.g. "@you@mastodon.social". */
  mastodon?: string;
  /** Eventbrite promo code for the speaker's audience, pre-applied by their /s/ link. */
  promoCode?: string;
  /** Server time (ms) of the last save in the admin. */
  updatedAt?: number;
}

export interface Room {
  $key?: string;
  /** What sessions store in their `room`, and the schedule column heading. */
  name: string;
  /** How to find the room from registration, shown on the home page and session pages. */
  directions?: string;
  /** Schedule column order, lowest first. */
  order?: number;
}

/**
 * Stored at speakerInvites/<token>. The token is the secret in the speaker's edit link, so it's
 * random rather than the speaker's key, which is public in the speakers list.
 */
export interface SpeakerInvite {
  $key?: string;
  /** Key of the speaker this invite may edit. */
  speaker: string;
  name: string;
  email: string;
  createdAt?: number;
  /** Server time (ms) the invite was last emailed. */
  emailedAt?: number;
  /** Server time (ms) the share kit was last emailed. */
  kitEmailedAt?: number;
}

/** A speaker's answer to an accepted Proposal, at speakerResponses/<session>/<speaker>. */
export interface SpeakerResponse {
  /** `waiting` until they answer. */
  status: 'waiting' | 'confirmed' | 'declined';
  /** Server time (ms) they were emailed the acceptance. Until then their speaker link hides it. */
  notifiedAt?: number;
  respondedAt?: number;
}

/** What /api/speaker-edit/<token> answers (see DataService.speakerLink). */
export interface SpeakerLinkData {
  /** The link's speaker, and just the names of the people they present with. */
  speakers: Speaker[];
  sessions: Session[];
  /** By session, for sessions that came from an accepted Proposal. */
  responses: Record<string, SpeakerResponse['status']>;
}

/** Adds a speaker link's items to the live ones, keeping whichever copy was saved last. */
function withLinked<T extends { $key?: string; updatedAt?: number }>(live: T[], linked: T[] = []) {
  if (!linked.length) return live;
  const newer = linked.filter((item) => {
    const same = live.find((other) => other.$key === item.$key);
    return !same || (item.updatedAt ?? 0) > (same.updatedAt ?? 0);
  });
  const keys = new Set(newer.map((item) => item.$key));
  return [...live.filter((item) => !keys.has(item.$key)), ...newer];
}

export interface Feedback {
  $key?: string;
  speaker: number;
  content: number;
  recommendation: number;
  comment: string;
}

/**
 * Site-wide switches, stored at settings so changing one needs no deploy. Admins set them on the
 * admin Site settings page; anyone can read them.
 */
export interface Settings {
  /** Whether the schedule has been announced (see DataService.showSchedule). */
  showSchedule?: boolean;
  /** The day of the conference, YYYY-MM-DD; to be announced while unset (see event-date.ts). */
  eventDate?: string;
  /** Whether every page says this is a preview (see DataService.showPreviewBanner). */
  showPreviewBanner?: boolean;
  /** Whether the site invites new sponsors (see DataService.showSponsor). On unless set to false. */
  showSponsor?: boolean;
  /** Whether the site sells tickets (see DataService.showRegister). On unless set to false. */
  showRegister?: boolean;
  /**
   * Whether Volunteers can sign up at /volunteer (see volunteerSignUpsOpenAt). Off unless set to
   * true, and closed after the event day either way.
   */
  volunteerSignUpsOpen?: boolean;
  /**
   * Who takes ticket orders: Eventbrite's embedded checkout, or the site's own checkout through
   * Stripe (see DataService.ticketProvider). Eventbrite unless set to 'stripe'.
   */
  ticketProvider?: 'eventbrite' | 'stripe';
  /**
   * Minutes between back-to-back talks for attendees to get to the next one (see sessionEnd).
   * DEFAULT_TRAVEL_MINUTES while unset.
   */
  travelMinutes?: number;
  /** The day the call for speakers opened, YYYY-MM-DD, shown on the CFP page. */
  cfpOpens?: string;
  /**
   * The last day to submit a session, YYYY-MM-DD, until 11:59pm Central (see cfpStateAt). The call
   * for speakers shows only while it's set and hasn't passed, so a new year leaves it unset until
   * the CFP is announced.
   */
  cfpCloses?: string;
  /**
   * The day the home page starts showing directions and other venue details, YYYY-MM-DD. The Monday
   * of the event's week while unset (see venueDetailsDate).
   */
  venueDetailsFrom?: string;
  /** The attendee survey, linked on the home page on the day of the event. */
  surveyLink?: string;
}

@Injectable({ providedIn: 'root' })
export class DataService {
  db = inject(DATABASE);
  private auth = inject(AuthService);
  private year = environment.year;

  /** Every speaker for admins; only published ones for everyone else (see readable). */
  speakers = listResource<Speaker>(() => this.readable('speakers', 'name'), '$key', {
    transferKey: `speakers-${this.year}`,
    localStorageKey: `speakerCache${this.year}`,
    sortBy: 'name',
  });

  /** Every session for admins; only published ones for everyone else (see readable). */
  schedule = listResource<Session>(() => this.readable('schedule', 'title'), '$key', {
    transferKey: `schedule-${this.year}`,
    localStorageKey: `sessionsCache${this.year}`,
    sortBy: 'title',
  });

  /**
   * The speakers or sessions this visitor may read. The database rules only let admins read
   * unpublished ones, and refuse anyone else a list that isn't limited to published ones. Nothing is
   * asked for until it's known whether the visitor is an admin.
   */
  private readable(path: 'speakers' | 'schedule', order: string) {
    if (!this.auth.adminKnown()) return undefined;
    return this.auth.isAdmin()
      ? query(this.ref(path), orderByChild(order))
      : query(this.ref(path), orderByChild('published'), equalTo(true));
  }

  /**
   * What the speaker link being used opens: its speaker and their sessions, published or not. It
   * comes from the server, because the database rules can't tell who holds a speaker link.
   */
  speakerLink = signal<SpeakerLinkData | undefined>(undefined);

  /** Reads speakerLink again, e.g. after a save. */
  async loadSpeakerLink(token: string) {
    const response = await fetch(`/api/speaker-edit/${encodeURIComponent(token)}`);
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? `Loading failed (${response.status})`);
    this.speakerLink.set(result);
  }

  /** The sessions this visitor may read, with the speaker link's. */
  allSessions = computed(() => withLinked(this.schedule(), this.speakerLink()?.sessions));

  private savedRooms = listResource<Room>(
    () => query(this.ref('rooms'), orderByChild('order')),
    '$key',
    {
      transferKey: `rooms-${this.year}`,
      localStorageKey: `roomsCache${this.year}`,
    },
  );

  /**
   * The event's rooms, in schedule order, as edited at /admin/rooms. Until any are saved there,
   * the defaults from environment.venueRooms.
   */
  rooms = computed<Room[]>(() =>
    this.savedRooms().length ? this.savedRooms() : environment.venueRooms,
  );

  /** Whether rooms come from the database rather than the environment defaults. */
  roomsSaved = computed(() => this.savedRooms().length > 0);

  /** The admins' site-wide settings, from Site settings; empty while unset or unreadable. */
  settings = objectResource<Settings>(() => this.ref('settings'), {
    initialValue: {},
    transferKey: `settings-${this.year}`,
    localStorageKey: `settingsCache${this.year}`,
  });

  /**
   * Keeps the event date in step with the settings. It starts from what the server sent or the last
   * visit remembered, so the first render has it, then follows changes. The server has its own way
   * to fill it in (src/server.ts), for requests that don't render a page.
   */
  constructor() {
    const { eventDate } = this.settings();
    if (eventDate) useEventDate(eventDate);
  }
  private followEventDate = effect(() => {
    if (this.settings.loaded()) useEventDate(this.settings().eventDate);
  });

  /**
   * Whether every page carries a banner saying the site is a preview, for a new year's site before
   * it's announced. Admins switch it on from Site settings. Off while it's unset or can't be read.
   */
  showPreviewBanner = computed(() => this.settings().showPreviewBanner === true);

  /**
   * Whether the schedule has been announced, which admins switch on from Site settings. Until
   * then the site has no Schedule link, and session pages, speakers' edit pages, calendar files,
   * the sitemap and the data for search engines leave out times and rooms. Off while it's unset or
   * can't be read.
   */
  showSchedule = computed(() => this.settings().showSchedule === true);

  /**
   * Whether the site invites new sponsors: the Sponsor link in the menu and the calls to sponsor on
   * the home page. Admins switch it off from Site settings once it's too late to sponsor (the day
   * of the event, say). Sponsors' logos and the /sponsors page itself stay. On while it's unset or
   * can't be read.
   */
  showSponsor = computed(() => this.settings().showSponsor !== false);

  /**
   * Whether the site sells tickets, which admins can switch off from Site settings. Tickets also
   * stop by themselves after the event day (see ticketsOnSale). On while it's unset or can't be read.
   */
  showRegister = computed(() => this.settings().showRegister !== false);

  /**
   * Whether the admins have opened volunteer sign-ups from Site settings. They also close by
   * themselves after the event day (see volunteerSignUpsOpen).
   * Off while it's unset or can't be read.
   */
  volunteerSignUpsSwitch = computed(() => this.settings().volunteerSignUpsOpen === true);

  /** Whether tickets are sold by the site through Stripe, not by Eventbrite's widget. */
  sellsWithStripe = computed(() => this.settings().ticketProvider === 'stripe');

  /** Minutes back-to-back talks end before the next one, which admins set on Site settings. */
  travelMinutes = computed(() => travelMinutes(this.settings()));

  /** The call for speakers' close date (YYYY-MM-DD), or undefined until it's announced. */
  cfpCloses = computed(() => this.settings().cfpCloses);
  /** The call for speakers' open date (YYYY-MM-DD), if set. */
  cfpOpens = computed(() => this.settings().cfpOpens);
  /** The attendee survey, or undefined until there is one. */
  surveyLink = computed(() => this.settings().surveyLink);

  /**
   * Changes a site-wide setting for everyone right away, or clears it with null. Admins only; the
   * database rules check.
   */
  setSetting<K extends keyof Settings>(key: K, value: Settings[K] | null) {
    return set(this.ref(`settings/${key}`), value);
  }

  /**
   * Adds a room at the end of the schedule, or returns the existing one with that name (ignoring
   * case). If rooms are still the environment defaults, those are saved first so they're kept.
   */
  async addRoom(name: string): Promise<string> {
    name = name.trim();
    const existing = this.rooms().find((room) => room.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing.name;
    const saved = this.savedRooms();
    const toWrite: Room[] = saved.length
      ? [{ name, order: Math.max(...saved.map((room, i) => room.order ?? i)) + 1 }]
      : [...environment.venueRooms, { name }].map((room, order) => ({ ...room, order }));
    const updates = {};
    for (const room of toWrite) {
      updates[push(this.ref('rooms')).key] = {
        name: room.name,
        directions: room.directions || null,
        order: room.order,
      };
    }
    await update(this.ref('rooms'), updates);
    return name;
  }

  /**
   * Schedule columns for some sessions, in order: the event's rooms, then any other room a session
   * in a single column has been given, so it still shows up. Sessions that span the schedule never
   * add a column.
   */
  scheduleRooms(sessions: Session[]): string[] {
    const rooms = this.rooms().map((room) => room.name);
    const others = sessions
      .filter((session) => session.room && !spansSchedule(session))
      .map((session) => session.room);
    return [...new Set([...rooms, ...others])];
  }

  /**
   * Speakers marked Published in the admin, which are the public ones. The speakers page, nav link,
   * home page section and sitemap entries all appear once there's at least one.
   */
  publishedSpeakers = computed(() =>
    this.speakers().filter((speaker) => speaker.published && speaker.name),
  );

  /**
   * Speakers' time confirmations, by session then speaker (see speaker-invite/speaker-checklist).
   * Anyone can read them, like the schedule they describe; speakers confirm through the server.
   */
  timeConfirmations = objectResource<TimeConfirmations>(() => this.ref('timeConfirmations'), {
    initialValue: {},
  });

  /** Sessions marked Published in the admin, which are the public ones. */
  publishedSchedule = computed(() => this.schedule().filter((session) => session.published));

  private speakerMap = computed(
    () =>
      new Map(
        withLinked(this.speakers(), this.speakerLink()?.speakers).map((s) => [s.$key, s] as const),
      ),
  );

  speaker(key: string): Speaker | undefined {
    return this.speakerMap().get(key);
  }

  /**
   * Sessions the speaker is presenting, from each session's speakers map (id -> speaker key). Only
   * published ones, unless `unpublished` is set.
   */
  sessionsFor(speakerKey: string | undefined, { unpublished = false } = {}): Session[] {
    if (!speakerKey) return [];
    return (unpublished ? this.allSessions() : this.publishedSchedule()).filter((session) =>
      Object.values(session.speakers ?? {}).includes(speakerKey),
    );
  }

  /**
   * Takes in an ISO 8601 datetime string or Date and returns a friendly time e.g. "8 PM" in
   * Minnesota time.
   */
  customDateFormatter(isoDateTime: string | Date | null | undefined): string {
    return formatMinnesotaTime(isoDateTime);
  }

  /**
   * Saves an edited item, or creates one; for a new item the result's key is its id, available
   * right away. A bio or description in the item is rendered to HTML alongside it. What changed
   * goes in the edit log.
   */
  save(path: 'schedule' | 'speakers', item): Promise<unknown> & { key?: string | null } {
    console.log('Attempting to save', path, item);
    // updatedAt (server time) drives the sitemap's lastmod and busts cached share cards.
    const { $key: key, ...fields } = { ...item, updatedAt: serverTimestamp() };
    // A new item's id is made locally, so callers can use it before the write finishes.
    const id = key ?? push(ref(this.db, `devfest${environment.year}/${path}`)).key;
    // Looked up now, before the live data catches up with this save.
    const before = key ? this.stored(path, key) : undefined;
    const write = withRenderedMarkdown(fields).then((data) => {
      // Firebase rejects undefined values, so send null (which also clears the field).
      Object.keys(data).forEach((prop) => {
        if (data[prop] === undefined) {
          data[prop] = null;
        }
      });
      if (key) {
        return update(ref(this.db, `devfest${environment.year}/${path}/${key}`), data);
      }
      console.log('Pushing new item to', path, data);
      return set(ref(this.db, `devfest${environment.year}/${path}/${id}`), data);
    });
    // Only once the save has worked. A failed save is the caller's to handle, through `write`.
    write.then(
      () => this.recordEdit(path, id, key ? 'update' : 'create', before, fields),
      () => {},
    );
    return Object.assign(write, { key: key ? undefined : id });
  }

  /** Gives sessions new times and rooms in one save, so a swap never half happens. */
  async moveSessions(moves: { key: string; startTime: string | null; room: string | null }[]) {
    const edits = moves.map(({ key, startTime, room }) => ({
      key,
      before: this.stored('schedule', key),
      fields: { startTime, room },
    }));
    await update(
      this.ref('schedule'),
      Object.fromEntries(
        edits.flatMap(({ key, fields }) =>
          Object.entries({ ...fields, updatedAt: serverTimestamp() }).map(([field, value]) => [
            `${key}/${field}`,
            value,
          ]),
        ),
      ),
    );
    for (const { key, before, fields } of edits) {
      this.recordEdit('schedule', key, 'update', before, fields);
    }
  }

  delete(path: 'schedule' | 'speakers', item): Promise<void> {
    const itemRef = ref(this.db, `devfest${environment.year}/${path}/${item.$key}`);
    const before = this.stored(path, item.$key) ?? item;
    const removal = remove(itemRef);
    removal.then(
      () => this.recordEdit(path, item.$key, 'delete', before),
      () => {},
    );
    return removal;
  }

  /** Adds a speaker to a session's presenters. */
  async addSpeakerToSession(sessionKey: string, speakerKey: string) {
    const before = this.stored('schedule', sessionKey);
    const added = push(this.ref(`schedule/${sessionKey}/speakers`), speakerKey);
    await added;
    await this.recordEdit('schedule', sessionKey, 'update', before, {
      speakers: { ...before?.speakers, [added.key]: speakerKey },
    });
  }

  /** Takes a presenter off a session. `entryKey` is their id in the session's speakers map. */
  deleteSpeakerFromSession(session: Session, entryKey: string): Promise<void> {
    const speakerRef = ref(
      this.db,
      `devfest${environment.year}/schedule/${session.$key}/speakers/${entryKey}`,
    );
    const before = this.stored('schedule', session.$key) ?? session;
    const { [entryKey]: _removed, ...speakers } = { ...before.speakers };
    const removal = remove(speakerRef);
    removal.then(
      () => this.recordEdit('schedule', session.$key, 'update', before, { speakers }),
      () => {},
    );
    return removal;
  }

  /** The speaker or session as the live data has it, without waiting for anything to load. */
  private stored(path: EditLogPath, key: string): (Speaker & Session) | undefined {
    return path === 'speakers'
      ? this.speaker(key)
      : this.allSessions().find((session) => session.$key === key);
  }

  /** For an organizer: confirms a speaker's time for a session, e.g. after they said so by email. */
  async confirmTime(session: Session, speakerKey: string) {
    await set(this.ref(`timeConfirmations/${session.$key}/${speakerKey}`), {
      ...slotOf(session),
      at: serverTimestamp(),
      via: 'admin',
    });
    await this.recordTimeConfirmation(session, speakerKey);
  }

  /**
   * Adds a time confirmation to the session's edit log, once it's saved. Whoever is signed in made
   * it: an organizer, or someone with the speaker's link.
   */
  recordTimeConfirmation(session: Session, speakerKey: string) {
    const name = this.speaker(speakerKey)?.name || 'Speaker';
    const slot = `${formatMinnesotaTime(session.startTime)} in ${session.room}`;
    return this.recordEdit(
      'schedule',
      session.$key,
      'update',
      session,
      { timeConfirmed: `${name}: ${slot}` },
      speakerKey,
    );
  }

  /**
   * Adds a change to a speaker or session to the edit log (see shared/edit-log.ts): what changed
   * between `before` and the fields written in `after` (none for a delete), and who is signed in.
   * Call it once the change itself is saved. Best effort: it never throws, so a log that can't be
   * written doesn't get in the way of the edit.
   *
   * @param speaker For someone using a speaker's edit link to change one of that speaker's
   *   sessions: the speaker whose link it is. Their own profile needs no hint.
   */
  async recordEdit(
    path: EditLogPath,
    key: string,
    action: EditLogEntry['action'],
    before: Speaker | Session | undefined,
    after?: Partial<Speaker & Session> & { timeConfirmed?: string },
    speaker?: string,
  ) {
    try {
      // Loaded on demand, so only someone who edits downloads it.
      const { editChanges, editLogEntry } = await import('./edit-log');
      const changes = editChanges(before, after);
      if (action === 'update' && !changes) return;
      const user = await this.auth.currentUser();
      if (!user) return;
      const admin = await this.auth.checkAdmin();
      const item: Speaker & Session = { ...before, ...after };
      const label = path === 'speakers' ? item.name : item.title;
      const entry = editLogEntry({ path, key, label, action, changes }, user, admin, speaker);
      if (entry) {
        await push(this.ref('editLog'), { ...entry, at: serverTimestamp() });
      }
    } catch (error) {
      console.warn('Could not add this change to the edit log', error);
    }
  }

  /**
   * Creates an unpublished speaker, an unpublished session for them to fill in, and an invite, and
   * returns the invite's token. Speakers can edit their sessions but not create them, so each starts
   * with one; an admin adds any others, and sets the time and room.
   */
  async inviteSpeaker(name: string, email: string): Promise<string> {
    const speaker = this.save('speakers', { name, published: false });
    await speaker;
    await this.addPlaceholderSession(name, speaker.key);
    await this.ensureSpeakerPromoCode(speaker.key);
    return this.createSpeakerInvite(speaker.key, name, email);
  }

  /**
   * Gives a speaker their promo code, once there's an Eventbrite event to make it on. A failure
   * doesn't lose the speaker; saving them again retries.
   */
  async ensureSpeakerPromoCode(speakerKey: string) {
    if (!environment.eventbriteEventId) return;
    try {
      const before = this.stored('speakers', speakerKey);
      const promoCode = await createSpeakerPromoCode(await this.auth.idToken(), speakerKey);
      // The server saves the code on the speaker; this only notes that it did.
      await this.recordEdit('speakers', speakerKey, 'update', before, { promoCode });
    } catch (err) {
      console.error('Unable to create promo code', err);
      alert(`The speaker's promo code wasn't created: ${err.message}. Saving them again retries.`);
    }
  }

  /** Creates a private edit link for an existing speaker without changing their profile or sessions. */
  async createSpeakerInvite(speakerKey: string, name: string, email: string): Promise<string> {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const token = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    await set(this.ref(`speakerInvites/${token}`), {
      speaker: speakerKey,
      name,
      email,
      createdAt: serverTimestamp(),
    });
    return token;
  }

  async updateSpeakerInviteEmail(invite: SpeakerInvite, email: string) {
    const result = await runTransaction(
      this.ref(`speakerInvites/${invite.$key}`),
      (current: SpeakerInvite | null) => {
        // An uncached invite starts as null. Let Firebase check it against the server.
        if (!current) return null;
        if (
          current.speaker !== invite.speaker ||
          (current.email !== invite.email && current.email !== email)
        ) {
          return undefined;
        }
        return { ...current, email };
      },
      { applyLocally: false },
    );
    if (!result.committed || !result.snapshot.exists()) {
      throw new Error('This invite has changed. Reload the page and try again.');
    }
  }

  /** An unpublished session with just a default title and the speaker on it. */
  addPlaceholderSession(name: string, speakerKey: string) {
    return this.save('schedule', {
      title: placeholderSessionTitle(name),
      published: false,
      speakers: { [push(this.ref('schedule')).key]: speakerKey },
    });
  }

  /** Admin only: invites sent to a speaker, so their edit link can be found again. */
  async invitesFor(speakerKey: string): Promise<SpeakerInvite[]> {
    const snapshot = await get(
      query(this.ref('speakerInvites'), orderByChild('speaker'), equalTo(speakerKey)),
    );
    const invites: SpeakerInvite[] = [];
    snapshot.forEach((child) => {
      invites.push({ ...child.val(), $key: child.key });
    });
    return invites;
  }

  ref(path: string) {
    return ref(this.db, `devfest${this.year}/${path}`);
  }
}
