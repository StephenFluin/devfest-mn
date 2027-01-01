import { randomUUID } from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import { environment } from './environments/environment';
import { cfpStateAt } from './app/shared/cfp-deadline';
import type { Settings } from './app/shared/data.service';
import {
  checkSubmission,
  type ProposalDetails,
  proposalState,
  submitProblem,
  publicStatus,
  type Submitter,
  type SubmitterDecisions,
  type SubmitterDetails,
} from './app/shared/proposals';
import {
  type DatabaseFetch,
  publicDatabase,
  rateLimiter,
  readJson,
  serviceDatabase,
  signedInPerson,
} from './server-helpers';

/**
 * The call for speakers' submissions, from /speaker-cfp/submit. The database rules can't work out
 * when the call for speakers closes (11:59pm Central on a date in the settings), so browsers can't
 * write Proposals: the server checks, then writes with its own service account, the same way as
 * Volunteers' Sign-ups. Admins' decisions are kept apart, and submitters
 * see one only once they've been emailed about it.
 */

const base = `devfest${environment.year}`;
const KEY = /^[A-Za-z0-9_-]{1,64}$/;
const timestamp = { '.sv': 'timestamp' };

interface Person {
  email: string;
  key: string;
  record: Submitter | null;
}

/** The signed-in person and what they've submitted, or undefined after answering 401. */
const signedIn = (req: Request, res: Response) =>
  signedInPerson<Submitter>(req, res, (key) => `${base}/proposals/${key}`);

/** What to write for a submission. null clears an optional field that was emptied. */
function submissionUpdate(
  person: Person,
  key: string,
  submitter: SubmitterDetails,
  proposal: ProposalDetails,
) {
  const talk = `talks/${key}`;
  return {
    email: person.email,
    name: submitter.name,
    bio: submitter.bio,
    company: submitter.company ?? null,
    website: submitter.website ?? null,
    linkedin: submitter.linkedin,
    location: submitter.location,
    work: submitter.work ?? null,
    [`${talk}/title`]: proposal.title,
    [`${talk}/abstract`]: proposal.abstract,
    [`${talk}/format`]: proposal.format,
    [`${talk}/notes`]: proposal.notes ?? null,
    [`${talk}/coSpeakers`]: proposal.coSpeakers ?? null,
    [`${talk}/updatedAt`]: timestamp,
  };
}

export function addProposalRoutes(app: Express) {
  const readLimit = rateLimiter(600, 60_000, 'requests');
  const writeLimit = rateLimiter(60, 60_000, 'submissions');
  // Room for the longest abstract, bio and notes, even in scripts that take several bytes a letter.
  const json = express.json({ limit: '64kb' });

  /** The server's own database access, or undefined after answering. */
  const service = async (res: Response): Promise<DatabaseFetch | undefined> => {
    const db = await serviceDatabase();
    if (!db) res.status(503).json({ error: 'Submissions are not configured on this server' });
    return db;
  };

  /** The same, only while submissions are open. */
  const openForChanges = async (res: Response): Promise<DatabaseFetch | undefined> => {
    const db = await service(res);
    if (!db) return undefined;
    const settings = await readJson<Settings | null>(publicDatabase(`${base}/settings`));
    if (cfpStateAt(settings ?? {}) !== 'open') {
      res.status(409).json({ error: 'The call for speakers is closed' });
      return undefined;
    }
    return db;
  };

  /** What was decided about a person's Proposals. Only publicStatus may reach them. */
  const decisionsFor = (db: DatabaseFetch, person: Person) =>
    readJson<SubmitterDecisions | null>(db(`${base}/proposalDecisions/${person.key}`));

  /** Writes to the person's record, then answers with everything they've submitted. */
  const saveAndAnswer = async (
    res: Response,
    db: DatabaseFetch,
    person: Person,
    update: Record<string, unknown>,
  ) => {
    const path = `${base}/proposals/${person.key}`;
    await readJson(db(path, { method: 'PATCH', body: JSON.stringify(update) }));
    res.json(
      proposalState(
        person.email,
        await readJson<Submitter | null>(db(path)),
        await decisionsFor(db, person),
      ),
    );
  };

  /** The Proposal in the address, if it's the caller's and not withdrawn, or 404. */
  const ownProposal = (req: Request, res: Response, person: Person): string | undefined => {
    const key = String(req.params['proposal']);
    const proposal =
      KEY.test(key) && Object.hasOwn(person.record?.talks ?? {}, key)
        ? person.record.talks[key]
        : undefined;
    if (!proposal || proposal.withdrawnAt) {
      res.status(404).json({ error: "We couldn't find that submission" });
      return undefined;
    }
    return key;
  };

  /** What the caller has submitted, open or closed. */
  app.get('/api/proposals', async (req, res) => {
    try {
      if (!readLimit(res)) return;
      res.set('Cache-Control', 'private, no-store');
      const person = await signedIn(req, res);
      if (!person) return;
      const db = await service(res);
      if (!db) return;
      res.json(proposalState(person.email, person.record, await decisionsFor(db, person)));
    } catch (error) {
      console.error('Error reading proposals:', error);
      res.status(502).json({ error: 'Unable to load your submissions' });
    }
  });

  /** Submits a session. */
  app.post('/api/proposals', json, async (req, res) => {
    try {
      if (!writeLimit(res)) return;
      const person = await signedIn(req, res);
      if (!person) return;
      const checked = checkSubmission(req.body, person.email);
      if ('error' in checked) {
        res.status(400).json({ error: checked.error });
        return;
      }
      const problem = submitProblem(person.record?.talks);
      if (problem) {
        res.status(409).json({ error: problem });
        return;
      }
      const db = await openForChanges(res);
      if (!db) return;
      const key = randomUUID();
      await saveAndAnswer(res, db, person, {
        ...submissionUpdate(person, key, checked.submitter, checked.proposal),
        [`talks/${key}/submittedAt`]: timestamp,
      });
    } catch (error) {
      console.error('Error saving a proposal:', error);
      res.status(502).json({ error: 'Unable to submit your session' });
    }
  });

  /** Changes a Proposal, and the submitter's details, until the call for speakers closes. */
  app.put('/api/proposals/:proposal', json, async (req, res) => {
    try {
      if (!writeLimit(res)) return;
      const person = await signedIn(req, res);
      if (!person) return;
      const key = ownProposal(req, res, person);
      if (!key) return;
      const checked = checkSubmission(req.body, person.email);
      if ('error' in checked) {
        res.status(400).json({ error: checked.error });
        return;
      }
      const db = await openForChanges(res);
      if (!db) return;
      const decision = (await decisionsFor(db, person))?.talks?.[key];
      // What they were told is about the version they were told about.
      if (decision?.emailStartedAt || publicStatus(decision) !== 'submitted') {
        res
          .status(409)
          .json({ error: "We've already decided on this session, so it can't change" });
        return;
      }
      await saveAndAnswer(
        res,
        db,
        person,
        submissionUpdate(person, key, checked.submitter, checked.proposal),
      );
    } catch (error) {
      console.error('Error changing a proposal:', error);
      res.status(502).json({ error: 'Unable to save your changes' });
    }
  });

  /**
   * Withdraws a Proposal, even after the call for speakers closes, until its submitter has been told
   * it's accepted (they then answer from their speaker link) or not selected.
   */
  app.delete('/api/proposals/:proposal', async (req, res) => {
    try {
      if (!writeLimit(res)) return;
      const person = await signedIn(req, res);
      if (!person) return;
      const key = ownProposal(req, res, person);
      if (!key) return;
      const db = await service(res);
      if (!db) return;
      const status = publicStatus((await decisionsFor(db, person))?.talks?.[key]);
      if (status === 'accepted' || status === 'notSelected') {
        res.status(409).json({
          error:
            status === 'accepted'
              ? "Use the link in your acceptance email to tell us you can't make it"
              : "We've already decided on this session",
        });
        return;
      }
      await saveAndAnswer(res, db, person, { [`talks/${key}/withdrawnAt`]: timestamp });
    } catch (error) {
      console.error('Error withdrawing a proposal:', error);
      res.status(502).json({ error: 'Unable to withdraw your session' });
    }
  });
}
