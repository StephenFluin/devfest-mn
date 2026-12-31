import express, { type Express, type Request, type Response } from 'express';
import { environment } from './environments/environment';
import { icsFile } from './app/shared/calendar';
import type { Settings } from './app/shared/data.service';
import {
  fillCounts,
  isVolunteerKey,
  type Shift,
  shiftCalendarEvent,
  shiftStarted,
  shiftsOf,
  type SignUps,
  signUpProblem,
  volunteerDetails,
  type VolunteerDetails,
  volunteerKey,
  type VolunteerProfile,
  type VolunteerRole,
  volunteerSignUpsOpenAt,
  type VolunteerState,
} from './app/shared/volunteering';
import {
  bearerToken,
  type DatabaseFetch,
  publicDatabase,
  rateLimiter,
  readJson,
  serviceDatabase,
  userDatabase,
} from './server-helpers';

/**
 * Volunteers' own sign-ups, from /volunteer. The database rules can't count a Shift's Sign-ups or
 * compare time windows, so Volunteers can't write them directly: the server checks the switch,
 * the start time, the places left and the person's other Shifts, then writes with its own service
 * account (see docs/adr/0001-volunteer-sign-ups-through-the-server.md). Admins add people from the
 * admin instead, where they may overfill or double-book.
 */

const base = `devfest${environment.year}`;
const KEY = /^[A-Za-z0-9_-]{1,64}$/;

/** Who's calling, from their ID token, checked by the database itself (see signedIn). */
interface Volunteer {
  email: string;
  key: string;
  profile: VolunteerProfile | null;
}

/** The unverified claims of a Firebase ID token; signedIn has the database check them. */
function tokenEmail(idToken: string): string | undefined {
  try {
    const payload = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString());
    return typeof payload.email === 'string' ? payload.email : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The signed-in Volunteer, or undefined after answering 401. The rules let a Google-verified
 * email read its own profile, so a read with the caller's token both proves the token is genuine
 * and gets their details.
 */
async function signedIn(req: Request, res: Response): Promise<Volunteer | undefined> {
  const idToken = bearerToken(req);
  const email = idToken && tokenEmail(idToken);
  if (!email) {
    res.status(401).json({ error: 'Sign in with Google first' });
    return undefined;
  }
  const key = volunteerKey(email);
  // The email isn't verified yet, and the read below is what verifies it, so it must not be able to
  // redirect that read to a path anyone can read.
  if (!isVolunteerKey(key)) {
    res.status(401).json({ error: 'Sign in with Google again' });
    return undefined;
  }
  const response = await userDatabase(idToken)(`${base}/volunteerProfiles/${key}`);
  if (response.status !== 200) {
    res.status(401).json({ error: 'Sign in with Google again' });
    return undefined;
  }
  return { email, key, profile: await response.json() };
}

/** The server's own database access, or undefined after answering 503 (see serviceDatabase). */
async function service(res: Response): Promise<DatabaseFetch | undefined> {
  const db = await serviceDatabase();
  if (!db) {
    res.status(503).json({ error: 'Volunteer sign-ups are not configured on this server' });
  }
  return db;
}

const list = <T>(items: Record<string, T> | null): (T & { $key: string })[] =>
  Object.entries(items ?? {}).map(([$key, item]) => ({ ...item, $key }));

const detailsOf = (profile: VolunteerProfile | null): VolunteerDetails | undefined =>
  profile ? { name: profile.name, phone: profile.phone, note: profile.note } : undefined;

export function addVolunteerRoutes(app: Express) {
  /**
   * Every Sign-up, cached for a few seconds: each visit to /volunteer asks for the fill counts, and
   * a count a few seconds old is fine. Sign-ups through the server clear it, so people see their
   * own change at once.
   */
  let cached: { at: number; value: Promise<SignUps | null> } | undefined;
  const loadSignUps = (db: DatabaseFetch) => {
    if (!cached || Date.now() - cached.at > 5_000) {
      const value = readJson<SignUps | null>(db(`${base}/volunteerSignups`));
      value.catch(() => (cached = undefined));
      cached = { at: Date.now(), value };
    }
    return cached.value;
  };

  /**
   * One change at a time on this server, so two people can't both take a Shift's last place
   * between reading the counts and writing. (Separate server instances could still race; an Admin
   * can sort out a Shift that ends up one over.)
   */
  let queue: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T>(change: () => Promise<T>): Promise<T> => {
    const run = queue.then(change, change);
    queue = run.catch(() => undefined);
    return run;
  };

  const state = async (db: DatabaseFetch, volunteer?: Volunteer): Promise<VolunteerState> => {
    const signUps = await loadSignUps(db);
    return {
      filled: fillCounts(signUps),
      ...(volunteer && {
        me: {
          email: volunteer.email,
          profile: detailsOf(volunteer.profile),
          shifts: shiftsOf(volunteer.key, signUps),
        },
      }),
    };
  };

  const readLimit = rateLimiter(600, 60_000, 'requests');
  const writeLimit = rateLimiter(60, 60_000, 'sign-ups');

  /** How full each Shift is, and with a sign-in, the caller's own details and Shifts. */
  app.get('/api/volunteer', async (req, res) => {
    try {
      if (!readLimit(res)) return;
      res.set('Cache-Control', 'private, no-store');
      const volunteer = bearerToken(req) ? await signedIn(req, res) : undefined;
      if (bearerToken(req) && !volunteer) return;
      const db = await service(res);
      if (!db) return;
      res.json(await state(db, volunteer));
    } catch (error) {
      console.error('Error reading volunteer sign-ups:', error);
      res.status(502).json({ error: 'Unable to load the shifts' });
    }
  });

  /**
   * Signs the caller up for a Shift. Their details (name, phone, note) come with their first
   * Sign-up, or whenever they change them; after that a Sign-up needs none.
   */
  app.post('/api/volunteer/shifts/:shift', express.json({ limit: '8kb' }), async (req, res) => {
    try {
      if (!writeLimit(res)) return;
      const shiftKey = req.params.shift;
      if (!KEY.test(shiftKey)) {
        res.status(404).json({ error: 'No such shift' });
        return;
      }
      const volunteer = await signedIn(req, res);
      if (!volunteer) return;
      let details: VolunteerDetails | undefined;
      if (req.body && Object.keys(req.body).length) {
        const result = volunteerDetails(req.body);
        if ('error' in result) {
          res.status(400).json({ error: result.error });
          return;
        }
        details = result.details;
      } else if (!volunteer.profile) {
        res.status(400).json({ error: 'Tell us your name first', needsDetails: true });
        return;
      }
      const db = await service(res);
      if (!db) return;

      await oneAtATime(async () => {
        cached = undefined;
        const [settings, roles, shifts, signUps] = await Promise.all([
          readJson<Settings | null>(publicDatabase(`${base}/settings`)),
          readJson<Record<string, VolunteerRole> | null>(db(`${base}/volunteerRoles`)),
          readJson<Record<string, Shift> | null>(db(`${base}/volunteerShifts`)),
          loadSignUps(db),
        ]);
        if (!volunteerSignUpsOpenAt(settings?.volunteerSignUpsOpen, Date.now())) {
          res.status(409).json({ error: 'Volunteer sign-ups are closed' });
          return;
        }
        const allShifts = list(shifts);
        const shift = allShifts.find((item) => item.$key === shiftKey);
        if (!shift) {
          res.status(404).json({ error: 'No such shift' });
          return;
        }
        const problem = signUpProblem({
          shift,
          shifts: allShifts,
          mine: shiftsOf(volunteer.key, signUps),
          filled: fillCounts(signUps)[shiftKey] ?? 0,
          now: Date.now(),
          roleName: (key) => roles?.[key]?.name ?? 'other',
        });
        if (problem) {
          res.status(409).json({ error: problem });
          return;
        }
        const profile = `volunteerProfiles/${volunteer.key}`;
        await readJson(
          db(base, {
            method: 'PATCH',
            body: JSON.stringify({
              [`volunteerSignups/${shiftKey}/${volunteer.key}`]: {
                signedUpAt: { '.sv': 'timestamp' },
              },
              ...(details && {
                [`${profile}/email`]: volunteer.email,
                [`${profile}/name`]: details.name,
                [`${profile}/phone`]: details.phone ?? null,
                [`${profile}/note`]: details.note ?? null,
              }),
            }),
          }),
        );
        cached = undefined;
        const profileNow = details ? { ...volunteer.profile, ...details } : volunteer.profile;
        res.json(await state(db, { ...volunteer, profile: profileNow as VolunteerProfile }));
      });
    } catch (error) {
      console.error('Error signing up a volunteer:', error);
      res.status(502).json({ error: 'Unable to sign you up' });
    }
  });

  /** Takes the caller off a Shift, until it starts. */
  app.delete('/api/volunteer/shifts/:shift', async (req, res) => {
    try {
      if (!writeLimit(res)) return;
      const shiftKey = req.params.shift;
      if (!KEY.test(shiftKey)) {
        res.status(404).json({ error: 'No such shift' });
        return;
      }
      const volunteer = await signedIn(req, res);
      if (!volunteer) return;
      const db = await service(res);
      if (!db) return;
      await oneAtATime(async () => {
        const [shift, signUp] = await Promise.all([
          readJson<Shift | null>(db(`${base}/volunteerShifts/${shiftKey}`)),
          readJson<unknown>(db(`${base}/volunteerSignups/${shiftKey}/${volunteer.key}`)),
        ]);
        if (!shift || !signUp) {
          res.status(404).json({ error: "You're not on that shift" });
          return;
        }
        if (shiftStarted(shift, Date.now())) {
          res.status(409).json({ error: 'This shift has already started' });
          return;
        }
        await readJson(
          db(`${base}/volunteerSignups/${shiftKey}/${volunteer.key}`, { method: 'DELETE' }),
        );
        cached = undefined;
        res.json(await state(db, volunteer));
      });
    } catch (error) {
      console.error('Error cancelling a volunteer sign-up:', error);
      res.status(502).json({ error: 'Unable to cancel' });
    }
  });

  /** Changes the caller's name, phone or note. */
  app.put('/api/volunteer/me', express.json({ limit: '8kb' }), async (req, res) => {
    try {
      if (!writeLimit(res)) return;
      const volunteer = await signedIn(req, res);
      if (!volunteer) return;
      const result = volunteerDetails(req.body);
      if ('error' in result) {
        res.status(400).json({ error: result.error });
        return;
      }
      const db = await service(res);
      if (!db) return;
      const { name, phone, note } = result.details;
      await readJson(
        db(`${base}/volunteerProfiles/${volunteer.key}`, {
          method: 'PUT',
          body: JSON.stringify({
            email: volunteer.profile?.email ?? volunteer.email,
            name,
            phone,
            note,
          }),
        }),
      );
      res.json(
        await state(db, { ...volunteer, profile: { email: volunteer.email, ...result.details } }),
      );
    } catch (error) {
      console.error('Error saving volunteer details:', error);
      res.status(502).json({ error: 'Unable to save your details' });
    }
  });
}

/**
 * A Shift as a calendar file, /calendar/volunteer-<shift key>.ics, for Apple Calendar and Outlook.
 * Answers 404 for a Shift that doesn't exist. Roles and Shifts are public; who's on them isn't.
 */
export async function sendShiftCalendar(res: Response, shiftKey: string) {
  const shift = await readJson<Shift | null>(publicDatabase(`${base}/volunteerShifts/${shiftKey}`));
  if (!shift) {
    res.status(404).end();
    return;
  }
  const role = await readJson<VolunteerRole | null>(
    publicDatabase(`${base}/volunteerRoles/${shift.role}`),
  );
  const event = shiftCalendarEvent({ ...shift, $key: shiftKey }, role ?? undefined);
  res.set('Cache-Control', 'public, max-age=300');
  res.set('Content-Disposition', `inline; filename="volunteer-shift.ics"`);
  res.type('text/calendar; charset=utf-8').send(icsFile(event));
}
