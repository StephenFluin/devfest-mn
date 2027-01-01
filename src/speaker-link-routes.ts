import express, { type Express } from 'express';
import { environment } from './environments/environment';
import type {
  Session,
  Speaker,
  SpeakerInvite,
  SpeakerLinkData,
  SpeakerResponse,
} from './app/shared/data.service';
import { INVITE_TOKEN } from './app/speaker-invite/invite-email';
import { presents, SESSION_KEY } from './app/speaker-invite/speaker-session-edit';
import { createMailer } from './mailer';
import {
  type DatabaseFetch,
  publicDatabase,
  rateLimiter,
  readJson,
  serviceDatabase,
} from './server-helpers';

/**
 * What the page behind a speaker link reads, and a speaker's answer to being accepted. Holding the
 * link's token is the permission, as for the saves in server.ts. The server reads as itself,
 * because the database rules keep unpublished speakers and sessions to admins.
 */

const base = `devfest${environment.year}`;
const timestamp = { '.sv': 'timestamp' };
type Responses = Record<string, Record<string, SpeakerResponse>>;

/**
 * Whether a session was made from a Proposal whose acceptance hasn't been emailed yet. Someone who
 * already has a speaker link mustn't learn of it there, so the link acts as if it isn't theirs.
 */
export async function awaitingNews(db: DatabaseFetch, session: string, speaker: string) {
  const response = await readJson<SpeakerResponse | null>(
    db(`${base}/speakerResponses/${session}/${speaker}`),
  );
  return !!response && !response.notifiedAt;
}

export function addSpeakerLinkRoutes(app: Express) {
  const readLimit = rateLimiter(600, 60_000, 'requests');
  const writeLimit = rateLimiter(30, 60_000, 'answers');

  app.get('/api/speaker-edit/:token', async (req, res) => {
    try {
      if (!readLimit(res)) return;
      res.set('Cache-Control', 'private, no-store');
      const { token } = req.params;
      if (!INVITE_TOKEN.test(token)) {
        res.status(400).json({ error: 'Not an invite token' });
        return;
      }
      const db = await serviceDatabase();
      if (!db) {
        res.status(503).json({ error: 'Speaker links are not configured on this server' });
        return;
      }
      const invite = await readJson<SpeakerInvite | null>(
        publicDatabase(`${base}/speakerInvites/${token}`),
      );
      if (!invite?.speaker || !SESSION_KEY.test(invite.speaker)) {
        res.status(404).json({ error: 'No such invite' });
        return;
      }
      const own = invite.speaker;
      const [speakers, schedule, responses] = await Promise.all([
        readJson<Record<string, Speaker> | null>(db(`${base}/speakers`)),
        readJson<Record<string, Session> | null>(db(`${base}/schedule`)),
        readJson<Responses | null>(db(`${base}/speakerResponses`)),
      ]);
      if (!speakers?.[own]) {
        res.status(404).json({ error: 'No such speaker' });
        return;
      }
      const response = (session: string) => responses?.[session]?.[own];
      const sessions = Object.entries(schedule ?? {})
        .filter(
          ([key, session]) =>
            presents(session, own) && (!response(key) || !!response(key).notifiedAt),
        )
        .map(([$key, session]) => ({ ...session, $key }));
      const others = new Set(sessions.flatMap((item) => Object.values(item.speakers ?? {})));
      others.delete(own);
      const answer: SpeakerLinkData = {
        speakers: [
          { ...speakers[own], $key: own },
          ...[...others]
            .filter((key) => speakers[key])
            .map((key) => ({ $key: key, name: speakers[key].name })),
        ],
        sessions,
        responses: Object.fromEntries(
          sessions
            .filter((session) => response(session.$key))
            .map((session) => [session.$key, response(session.$key).status]),
        ),
      };
      res.json(answer);
    } catch (error) {
      console.error('Error reading a speaker link:', error);
      res.status(502).json({ error: 'Unable to load your speaker page' });
    }
  });

  /** Whether a speaker will give a session accepted from the call for speakers. */
  app.post(
    '/api/speaker-edit/:token/sessions/:session/response',
    express.json({ limit: '1kb' }),
    async (req, res) => {
      try {
        if (!writeLimit(res)) return;
        const { token, session: sessionKey } = req.params;
        const status = req.body?.response;
        if (
          !INVITE_TOKEN.test(token) ||
          !SESSION_KEY.test(sessionKey) ||
          (status !== 'confirmed' && status !== 'declined')
        ) {
          res.status(400).json({ error: 'Not an answer we understand' });
          return;
        }
        const db = await serviceDatabase();
        if (!db) {
          res.status(503).json({ error: 'Answers are not configured on this server' });
          return;
        }
        const [invite, session] = await Promise.all([
          readJson<SpeakerInvite | null>(publicDatabase(`${base}/speakerInvites/${token}`)),
          readJson<Session | null>(db(`${base}/schedule/${sessionKey}`)),
        ]);
        const path = `${base}/speakerResponses/${sessionKey}/${invite?.speaker}`;
        const response =
          invite?.speaker && SESSION_KEY.test(invite.speaker) && presents(session, invite.speaker)
            ? await readJson<SpeakerResponse | null>(db(path))
            : null;
        if (!response?.notifiedAt) {
          res.status(404).json({ error: "We couldn't find that session" });
          return;
        }
        if (response.status === status) {
          res.json({ response: status });
          return;
        }
        // The place may have gone to someone else, so only organizers can bring it back.
        if (response.status === 'declined') {
          res.status(409).json({
            error: `You already told us you can't make it. Email ${environment.contactEmail} if that changed.`,
          });
          return;
        }
        await readJson(
          db(path, { method: 'PATCH', body: JSON.stringify({ status, respondedAt: timestamp }) }),
        );
        res.json({ response: status });
        if (status === 'declined') {
          // Best effort: the Results page shows it too.
          await createMailer()
            .send({
              to: environment.contactEmail,
              subject: `${invite.name} can't give "${session.title}"`,
              text: [
                `${invite.name} (${invite.email}) told us they can't give "${session.title}".`,
                '',
                'You may want to offer the place to someone on the waitlist:',
                `${environment.siteUrl}/admin/proposals/results`,
              ].join('\n'),
            })
            .catch((error) => console.error('Error emailing organizers:', error));
        }
      } catch (error) {
        console.error('Error saving a speaker response:', error);
        if (!res.headersSent) res.status(502).json({ error: 'Unable to save your answer' });
      }
    },
  );
}
