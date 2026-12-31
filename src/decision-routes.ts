import { createHash, randomBytes, randomUUID } from 'node:crypto';
import express, { type Express, type Response as ExpressResponse } from 'express';
import { environment } from './environments/environment';
import type { Session, Speaker, SpeakerInvite } from './app/shared/data.service';
import { coSpeakerEmail, decisionEmail } from './app/shared/decision-email';
import { editChanges, type EditLogEntry, editLogEntry } from './app/shared/edit-log';
import { withRenderedMarkdown } from './app/shared/markdown';
import {
  canChangeDecision,
  coSpeakersOf,
  type Decision,
  isLinkedIn,
  isOwnProposal,
  type Outcome,
  type Proposal,
  type Submitter,
  type SubmitterDecisions,
} from './app/shared/proposals';
import { isVolunteerKey } from './app/shared/volunteering';
import { inviteLink } from './app/speaker-invite/invite-email';
import { presents } from './app/speaker-invite/speaker-session-edit';
import { createMailer, type Email } from './mailer';
import {
  type AdminUser,
  type DatabaseFetch,
  rateLimiter,
  readJson,
  requireAdmin,
  serviceDatabase,
  speakerEmailCc,
} from './server-helpers';

/**
 * Final Decisions on Proposals, and the emails that tell people. Deciding and emailing are separate
 * steps, so a slip can be undone before anyone hears of it.
 *
 * The server makes both, one at a time under a lock, and saves each Decision with the speakers and
 * session it makes in a single write. So a failure partway, a retry, or two Admins at once can't
 * leave duplicates.
 */

const base = `devfest${environment.year}`;
const PROPOSAL_KEY = /^[A-Za-z0-9_-]{1,40}$/;
const OUTCOMES: Outcome[] = ['accepted', 'waitlisted', 'rejected'];
const timestamp = { '.sv': 'timestamp' };
/** Longer than any decision or email takes; a server that died holding the lock loses it then. */
const LOCK_MS = 60_000;

type Update = Record<string, unknown>;

/** A reason to refuse that the Admin should read. */
class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Runs `work` while no other server or request is deciding or emailing. */
async function withLock<T>(db: DatabaseFetch, work: () => Promise<T>): Promise<T> {
  const path = `${base}/proposalLock`;
  const id = randomUUID();
  const read = async () => {
    const response = await db(path, { headers: { 'X-Firebase-ETag': 'true' } });
    return {
      etag: response.headers.get('etag') ?? '',
      held: await readJson<{ id: string; until: number } | null>(response),
    };
  };
  for (let attempt = 0; ; attempt++) {
    const { etag, held } = await read();
    if (!held || held.until < Date.now()) {
      const taken = await db(path, {
        method: 'PUT',
        headers: { 'if-match': etag },
        body: JSON.stringify({ id, until: Date.now() + LOCK_MS }),
      });
      if (taken.ok) break;
      if (taken.status !== 412) await readJson(taken);
    }
    if (attempt >= 20) {
      throw new Refusal(409, 'Another organizer is saving a decision. Try again in a moment.');
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  try {
    return await work();
  } finally {
    // Only our own: if this took too long, someone else may hold it by now.
    await read()
      .then(({ etag, held }) =>
        held?.id === id ? db(path, { method: 'DELETE', headers: { 'if-match': etag } }) : undefined,
      )
      .catch((error) => console.error('Error releasing the proposal lock:', error));
  }
}

/** A key like Firebase's own: they sort by when they were made. */
function newKey() {
  const alphabet = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
  let time = Date.now();
  let key = '';
  for (let i = 0; i < 8; i++) {
    key = alphabet[time % 64] + key;
    time = Math.floor(time / 64);
  }
  return key + [...randomBytes(12)].map((byte) => alphabet[byte % 64]).join('');
}

interface Year {
  speakers: Record<string, Speaker>;
  schedule: Record<string, Session>;
  invites: Record<string, SpeakerInvite>;
}

async function readYear(db: DatabaseFetch): Promise<Year> {
  const [speakers, schedule, invites] = await Promise.all([
    readJson<Year['speakers'] | null>(db(`${base}/speakers`)),
    readJson<Year['schedule'] | null>(db(`${base}/schedule`)),
    readJson<Year['invites'] | null>(db(`${base}/speakerInvites`)),
  ]);
  return { speakers: speakers ?? {}, schedule: schedule ?? {}, invites: invites ?? {} };
}

/** The newest speaker link for a speaker. */
const linkFor = (year: Year, speaker: string) =>
  Object.entries(year.invites)
    .filter(([, invite]) => invite.speaker === speaker)
    .sort(([, a], [, b]) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0]?.[0];

/** Notes a change in the edit log, as the admin's browser does for its own changes. */
function log(
  update: Update,
  user: AdminUser,
  change: Pick<EditLogEntry, 'path' | 'key' | 'label' | 'action'>,
  before: object | undefined,
  after?: object,
) {
  const entry = editLogEntry({ ...change, changes: editChanges(before, after) }, user, true);
  // Firebase refuses undefined, but JSON drops it.
  if (entry) update[`editLog/${newKey()}`] = { ...entry, at: timestamp };
}

/** Takes back what an acceptance nobody was emailed about made. */
function undoAcceptance(
  update: Update,
  year: Year,
  user: AdminUser,
  submitterKey: string,
  decisions: SubmitterDecisions,
  decision: Decision,
) {
  const session = year.schedule[decision.session];
  if (session?.published) {
    throw new Refusal(409, 'Its session is published. Unpublish the session first.');
  }
  if (decision.session) {
    update[`schedule/${decision.session}`] = null;
    update[`adminNotes/${decision.session}`] = null;
    update[`speakerResponses/${decision.session}`] = null;
    if (session) {
      log(
        update,
        user,
        { path: 'schedule', key: decision.session, label: session.title, action: 'delete' },
        session,
      );
    }
  }
  for (const key of Object.values(decision.madeSpeakers ?? {})) {
    const speaker = year.speakers[key];
    const links = Object.entries(year.invites).filter(([, invite]) => invite.speaker === key);
    const inUse =
      speaker?.published ||
      links.some(([, invite]) => invite.emailedAt) ||
      Object.entries(year.schedule).some(
        ([id, item]) => id !== decision.session && presents(item, key),
      );
    if (!speaker || inUse) continue;
    update[`speakers/${key}`] = null;
    for (const [token] of links) update[`speakerInvites/${token}`] = null;
    if (decisions.speaker === key) update[`proposalDecisions/${submitterKey}/speaker`] = null;
    log(update, user, { path: 'speakers', key, label: speaker.name, action: 'delete' }, speaker);
  }
}

/** Makes the session, and any speakers and speaker links it needs. */
async function makeSession(
  update: Update,
  year: Year,
  user: AdminUser,
  submitterKey: string,
  submitter: Submitter,
  decisions: SubmitterDecisions,
  proposalKey: string,
  proposal: Proposal,
): Promise<Pick<Decision, 'session' | 'speakers' | 'madeSpeakers'>> {
  const made: string[] = [];
  const speakerFor = async (
    person: Pick<Submitter, 'name' | 'email' | 'company' | 'website'> & {
      bio?: string;
      linkedin?: string;
    },
    known?: string,
  ) => {
    const email = person.email.trim().toLowerCase();
    let key =
      known && year.speakers[known]
        ? known
        : Object.values(year.invites).find(
            (invite) =>
              invite.email?.trim().toLowerCase() === email && year.speakers[invite.speaker],
          )?.speaker;
    if (!key) {
      key = newKey();
      made.push(key);
      const { name, bio, company, website } = person;
      const linkedin = isLinkedIn(person.linkedin) ? person.linkedin : undefined;
      const speaker = { name, bio, company, website, linkedin, published: false };
      update[`speakers/${key}`] = {
        ...(await withRenderedMarkdown(speaker)),
        updatedAt: timestamp,
      };
      log(
        update,
        user,
        { path: 'speakers', key, label: name, action: 'create' },
        undefined,
        speaker,
      );
    }
    if (!linkFor(year, key)) {
      update[`speakerInvites/${randomBytes(24).toString('base64url')}`] = {
        speaker: key,
        name: person.name,
        email: person.email,
        createdAt: timestamp,
      };
    }
    return key;
  };

  const speakers = [await speakerFor(submitter, decisions.speaker)];
  update[`proposalDecisions/${submitterKey}/speaker`] = speakers[0];
  for (const person of coSpeakersOf(proposal)) {
    const key = await speakerFor(person);
    if (!speakers.includes(key)) speakers.push(key);
  }
  // The Proposal's own key, so accepting it twice could only ever make one session.
  const session = {
    title: proposal.title,
    description: proposal.abstract,
    published: false,
    speakers: Object.fromEntries(speakers.map((key) => [newKey(), key])),
  };
  update[`schedule/${proposalKey}`] = {
    ...(await withRenderedMarkdown(session)),
    updatedAt: timestamp,
  };
  log(
    update,
    user,
    { path: 'schedule', key: proposalKey, label: proposal.title, action: 'create' },
    undefined,
    session,
  );
  update[`speakerResponses/${proposalKey}`] = Object.fromEntries(
    speakers.map((key) => [key, { status: 'waiting' }]),
  );
  return { session: proposalKey, speakers, madeSpeakers: made };
}

/** What one submitter's next email says, or why it has to wait. */
interface Notice {
  submitterKey: string;
  name: string;
  emails: Pick<Email, 'to' | 'cc' | 'subject' | 'text'>[];
  /** Changes whenever anything in the emails would, so what's sent is what the Admin read. */
  version: string;
  /** Why it can't be sent yet. */
  waiting?: string;
  /** What to record once it's sent. */
  talks: string[];
  links: string[];
}

/** The email a submitter is due, if there's anything they haven't been told. */
function noticeFor(
  submitterKey: string,
  submitter: Submitter,
  decisions: SubmitterDecisions,
  year: Year,
): Notice | undefined {
  const active = Object.entries(submitter.talks ?? {}).filter(([, talk]) => !talk.withdrawnAt);
  const due = active
    .map(([key]) => ({ key, decision: decisions.talks?.[key] }))
    .filter(({ decision }) => decision && !decision.emailedAt);
  if (!due.length) return undefined;
  const notice: Notice = {
    submitterKey,
    name: submitter.name,
    emails: [],
    version: '',
    talks: due.map(({ key }) => key),
    links: [],
  };
  // One email with everything beats an acceptance and a rejection on different days.
  const undecided = active.filter(([key]) => !decisions.talks?.[key]).length;
  if (undecided) {
    notice.waiting = `${undecided} of their proposals ${undecided > 1 ? 'are' : 'is'} still undecided`;
    return notice;
  }
  const accepted = due.filter(({ decision }) => decision.decision === 'accepted');
  if (accepted.some(({ decision }) => !year.schedule[decision.session])) {
    notice.waiting = 'the session made for an accepted proposal was deleted';
    return notice;
  }
  const titles = (outcome: Outcome) =>
    due
      .filter(({ decision }) => decision.decision === outcome)
      .map(({ key, decision }) => decision.snapshot?.title ?? submitter.talks[key].title);

  /** Each speaker's titles, submitter first. */
  const bySpeaker = new Map<string, string[]>();
  for (const { decision } of accepted) {
    for (const speaker of Object.values(decision.speakers ?? {})) {
      const theirs = bySpeaker.get(speaker) ?? [];
      bySpeaker.set(speaker, [...theirs, decision.snapshot.title]);
    }
  }
  const tokens = new Map([...bySpeaker.keys()].map((key) => [key, linkFor(year, key)]));
  if ([...tokens.values()].some((token) => !token)) {
    notice.waiting = 'an accepted speaker has no speaker link';
    return notice;
  }
  const own = Object.values(accepted[0]?.decision.speakers ?? {})[0];
  notice.emails.push({
    to: submitter.email,
    cc: accepted.length ? speakerEmailCc(submitter.email) : [],
    ...decisionEmail(
      submitter.name,
      {
        accepted: titles('accepted'),
        waitlisted: titles('waitlisted'),
        rejected: titles('rejected'),
      },
      own && inviteLink(tokens.get(own)),
    ),
  });
  for (const [speaker, theirs] of bySpeaker) {
    if (speaker === own) continue;
    const invite = year.invites[tokens.get(speaker)];
    notice.emails.push({
      to: invite.email,
      cc: speakerEmailCc(invite.email),
      ...coSpeakerEmail(invite.name, submitter.name, theirs, inviteLink(tokens.get(speaker))),
    });
  }
  notice.links = [...tokens.values()];
  notice.version = createHash('sha256')
    .update(JSON.stringify([notice.emails, due.map(({ key, decision }) => [key, decision.at])]))
    .digest('hex');
  return notice;
}

export function addDecisionRoutes(app: Express) {
  const limit = rateLimiter(300, 60_000, 'requests');
  const json = express.json({ limit: '4kb' });

  const service = async () => {
    const db = await serviceDatabase();
    if (!db) throw new Refusal(503, 'Decisions are not configured on this server');
    return db;
  };
  const save = (db: DatabaseFetch, update: Update) =>
    readJson(db(base, { method: 'PATCH', body: JSON.stringify(update) }));
  const fail = (res: ExpressResponse, error: unknown, message: string) => {
    if (error instanceof Refusal) {
      res.status(error.status).json({ error: error.message });
    } else {
      console.error(`${message}:`, error);
      res.status(502).json({ error: message });
    }
  };

  /**
   * Decides on a Proposal, or with no `decision` moves it back to undecided. `proposalUpdatedAt` and
   * `decidedAt` say which version the Admin was looking at, so nobody decides on something that
   * changed under them.
   */
  app.post('/api/admin/proposals/:submitter/:proposal/decision', json, async (req, res) => {
    try {
      if (!limit(res)) return;
      const admin = await requireAdmin(req, res, 'decide on proposals');
      if (!admin) return;
      const submitterKey = String(req.params['submitter']);
      const proposalKey = String(req.params['proposal']);
      const outcome: Outcome | null = req.body?.decision ?? null;
      if (
        !isVolunteerKey(submitterKey) ||
        !PROPOSAL_KEY.test(proposalKey) ||
        (outcome !== null && !OUTCOMES.includes(outcome))
      ) {
        throw new Refusal(400, 'Not a decision on a proposal');
      }
      const db = await service();
      const made = await withLock(db, async () => {
        const [submitter, stored, year] = await Promise.all([
          readJson<Submitter | null>(db(`${base}/proposals/${submitterKey}`)),
          readJson<SubmitterDecisions | null>(db(`${base}/proposalDecisions/${submitterKey}`)),
          readYear(db),
        ]);
        const talks = submitter?.talks ?? {};
        const proposal = Object.hasOwn(talks, proposalKey) ? talks[proposalKey] : undefined;
        if (!proposal) throw new Refusal(404, 'No such proposal');
        if (isOwnProposal(admin.user.email, submitter.email, proposal)) {
          throw new Refusal(403, 'This is your own proposal, so another organizer has to decide.');
        }
        const decisions = stored ?? {};
        const current = decisions.talks?.[proposalKey];
        if ((current?.at ?? null) !== (req.body?.decidedAt ?? null)) {
          throw new Refusal(409, 'Another organizer just decided on this. Check it and try again.');
        }
        if ((current?.decision ?? null) === outcome) return [];
        if (outcome && proposal.withdrawnAt) {
          throw new Refusal(409, 'This proposal was withdrawn.');
        }
        if (outcome && proposal.updatedAt !== req.body?.proposalUpdatedAt) {
          throw new Refusal(409, 'This proposal was just edited. Read it again, then decide.');
        }
        if (!canChangeDecision(current)) {
          throw new Refusal(409, "They've been emailed about this, so the decision stays.");
        }
        if (!outcome && current?.emailedAt) {
          throw new Refusal(409, "They've been told it's on the waitlist. Accept or reject it.");
        }

        const update: Update = {};
        if (current?.decision === 'accepted') {
          undoAcceptance(update, year, admin.user, submitterKey, decisions, current);
        }
        const path = `proposalDecisions/${submitterKey}/talks/${proposalKey}`;
        if (!outcome) {
          update[path] = null;
          await save(db, update);
          return [];
        }
        const { name, bio, company, website, linkedin, location, work, email } = submitter;
        const { title, abstract, format, notes } = proposal;
        const coSpeakers = coSpeakersOf(proposal);
        const session =
          outcome === 'accepted'
            ? await makeSession(
                update,
                year,
                admin.user,
                submitterKey,
                submitter,
                decisions,
                proposalKey,
                proposal,
              )
            : {};
        const waitlistEmailedAt = current?.emailedAt ?? current?.waitlistEmailedAt;
        update[path] = {
          decision: outcome,
          at: timestamp,
          by: admin.user.email,
          snapshot: {
            title,
            abstract,
            format,
            notes,
            coSpeakers,
            submitter: { name, bio, company, website, linkedin, location, work, email },
          },
          ...session,
          ...(waitlistEmailedAt && { waitlistEmailedAt }),
        };
        await save(db, update);
        return 'madeSpeakers' in session ? session.madeSpeakers : [];
      });
      res.json({ madeSpeakers: made });
    } catch (error) {
      fail(res, error, 'Unable to save the decision');
    }
  });

  const noticeOf = async (db: DatabaseFetch, submitterKey: string) => {
    const [submitter, decisions, year] = await Promise.all([
      readJson<Submitter | null>(db(`${base}/proposals/${submitterKey}`)),
      readJson<SubmitterDecisions | null>(db(`${base}/proposalDecisions/${submitterKey}`)),
      readYear(db),
    ]);
    return {
      decisions,
      notice: submitter && noticeFor(submitterKey, submitter, decisions ?? {}, year),
    };
  };

  /** Everyone who hasn't been told about a Decision, with the exact emails they'd get. */
  app.get('/api/admin/proposal-emails', async (req, res) => {
    try {
      if (!limit(res)) return;
      res.set('Cache-Control', 'private, no-store');
      if (!(await requireAdmin(req, res, 'see decision emails'))) return;
      const db = await service();
      const [submitters, decisions, year] = await Promise.all([
        readJson<Record<string, Submitter> | null>(db(`${base}/proposals`)),
        readJson<Record<string, SubmitterDecisions> | null>(db(`${base}/proposalDecisions`)),
        readYear(db),
      ]);
      res.json(
        Object.entries(submitters ?? {})
          .map(([key, submitter]) => noticeFor(key, submitter, decisions?.[key] ?? {}, year))
          .filter(Boolean)
          .map(({ submitterKey, name, emails, version, waiting }) => ({
            submitterKey,
            name,
            emails,
            version,
            waiting,
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      );
    } catch (error) {
      fail(res, error, 'Unable to load the emails');
    }
  });

  /** Sends one submitter's email, and their co-speakers', if it's still what the Admin read. */
  app.post('/api/admin/proposal-emails/:submitter', json, async (req, res) => {
    try {
      if (!limit(res)) return;
      const admin = await requireAdmin(req, res, 'send decision emails');
      if (!admin) return;
      const submitterKey = String(req.params['submitter']);
      if (!isVolunteerKey(submitterKey)) throw new Refusal(400, 'Not a submitter');
      const db = await service();
      await withLock(db, async () => {
        const { decisions, notice } = await noticeOf(db, submitterKey);
        if (!notice) throw new Refusal(409, 'They have already been emailed.');
        if (notice.waiting) throw new Refusal(409, `Not sent, because ${notice.waiting}.`);
        if (notice.version !== req.body?.version) {
          throw new Refusal(409, 'This email changed since you read it. Read it again, then send.');
        }
        const mailer = createMailer();
        const own = `proposalDecisions/${submitterKey}`;
        const mark = (value: Record<string, unknown>) =>
          Object.fromEntries(
            notice.talks.flatMap((key) =>
              Object.entries(value).map(([field, item]) => [`${own}/talks/${key}/${field}`, item]),
            ),
          );
        // From here the decisions can't change, even if sending stops halfway.
        await save(db, mark({ emailStartedAt: timestamp }));
        const partial = decisions?.partialEmail;
        let sent = partial?.version === notice.version ? partial.sent : 0;
        try {
          for (const [i, email] of notice.emails.entries()) {
            if (i < sent) continue;
            await mailer.send({
              ...email,
              replyTo: environment.contactEmail,
              idempotencyKey: `${base}-${notice.version}-${i}`,
            });
            sent = i + 1;
            await save(db, { [`${own}/partialEmail`]: { version: notice.version, sent } });
          }
        } catch (error) {
          // A clear refusal of the first email means nobody has heard, so it can still change.
          if (!sent && String(error?.message).includes('Resend responded with 4')) {
            await save(db, mark({ emailStartedAt: null }));
          }
          throw error;
        }
        const update: Update = {
          ...mark({ emailedAt: timestamp, emailedBy: admin.user.email }),
          [`${own}/partialEmail`]: null,
        };
        for (const token of notice.links) update[`speakerInvites/${token}/emailedAt`] = timestamp;
        for (const key of notice.talks) {
          const decision = decisions.talks[key];
          if (decision.decision !== 'accepted') continue;
          for (const speaker of Object.values(decision.speakers ?? {})) {
            update[`speakerResponses/${decision.session}/${speaker}/notifiedAt`] = timestamp;
          }
        }
        await save(db, update);
      });
      res.json({ sent: true });
    } catch (error) {
      fail(res, error, "Unable to send the email. Trying again won't send anyone a second copy.");
    }
  });
}
