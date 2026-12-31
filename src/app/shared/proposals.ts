import { SESSION_LIMITS, SPEAKER_LIMITS } from '../speaker-invite/speaker-session-edit';

/**
 * Proposals: sessions people submit to the call for speakers at /speaker-cfp/submit (see
 * GLOSSARY.md). The server saves them (src/proposal-routes.ts), and Admins decide on them at
 * /admin/proposals.
 */

/** How long a session the submitter has in mind, as stored and as shown. */
export const PROPOSAL_FORMATS = [
  { value: 'talk', label: 'Talk (20–45 minutes)' },
  { value: 'workshop', label: 'Workshop (about 60 minutes)' },
  { value: 'other', label: 'Something else' },
] as const;

export type ProposalFormat = (typeof PROPOSAL_FORMATS)[number]['value'];

export const formatLabel = (format: string) =>
  PROPOSAL_FORMATS.find((item) => item.value === format)?.label ?? format;

/** Someone who would give the session with the submitter. They get their own speaker link. */
export interface CoSpeaker {
  name: string;
  email: string;
  bio?: string;
}

/** Up to three people can give a session together. */
export const MAX_CO_SPEAKERS = 2;

/** A Proposal's co-speakers; Firebase may return the list as an object. */
export const coSpeakersOf = (proposal: { coSpeakers?: CoSpeaker[] }): CoSpeaker[] =>
  Object.values(proposal.coSpeakers ?? {});

/** What someone writes about the session they want to give. */
export interface ProposalDetails {
  title: string;
  abstract: string;
  format: ProposalFormat;
  /** For the organizers only: links to past talks, equipment, anything else. */
  notes?: string;
  coSpeakers?: CoSpeaker[];
}

/** What someone writes about themselves, shared by all their Proposals. */
export interface SubmitterDetails {
  name: string;
  bio: string;
  company?: string;
  website?: string;
  /** Who they are: LinkedIn, or another profile for someone without one (see isLinkedIn). */
  linkedin: string;
  /** Where they'd travel from, which could be anywhere. For the organizers only. */
  location: string;
  /** Links to past talks and other work, as they typed them. For the organizers only. */
  work?: string;
}

/** proposals/<submitter key>/talks/<proposal key> */
export interface Proposal extends ProposalDetails {
  $key?: string;
  submittedAt?: number;
  updatedAt?: number;
  /** Set once the submitter takes it back. It stays, so Admins can see what happened to it. */
  withdrawnAt?: number;
}

/** proposals/<submitter key>: a person, keyed by their email (see volunteerKey), and their Proposals. */
export interface Submitter extends SubmitterDetails {
  email: string;
  talks?: Record<string, Proposal>;
}

/** What an Admin can decide about a Proposal. */
export type Outcome = 'accepted' | 'waitlisted' | 'rejected';

/** The final Decision about one Proposal. Submitters can't read these; the server writes them. */
export interface Decision {
  decision: Outcome;
  at?: number;
  by?: string;
  /** The Proposal and its submitter as they were when it was decided, which later edits don't touch. */
  snapshot?: ProposalDetails & { submitter: SubmitterDetails & { email: string } };
  /** The session made from it, once accepted. */
  session?: string;
  /** The keys of everyone giving it, once accepted: the submitter first. */
  speakers?: string[];
  /** Which of those were made by accepting it, rather than already being speakers. */
  madeSpeakers?: string[];
  /** Server time (ms) its email started sending. From then on the Decision stays. */
  emailStartedAt?: number;
  /** Server time (ms) the submitter was emailed about it. */
  emailedAt?: number;
  emailedBy?: string;
  /** When they were told it's on the waitlist, if this Decision followed that. */
  waitlistEmailedAt?: number;
}

/** proposalDecisions/<submitter key> */
export interface SubmitterDecisions {
  /** The speaker made from this person, once a Proposal of theirs was accepted. */
  speaker?: string;
  talks?: Record<string, Decision>;
  /** How far an email that failed partway got, so a retry skips who already has it. */
  partialEmail?: { version: string; sent: number } | null;
}

/** Whether a Decision can still change: until its email goes out, or any time from the waitlist. */
export const canChangeDecision = (decision: Decision | undefined) =>
  !decision ||
  (decision.decision === 'waitlisted'
    ? !decision.emailStartedAt || !!decision.emailedAt
    : !decision.emailStartedAt);

/** What one Admin thinks of a Proposal. It changes nothing by itself. */
export type Recommendation = 'accept' | 'maybe' | 'reject';

export const RECOMMENDATIONS: { value: Recommendation; label: string; ranked: boolean }[] = [
  { value: 'accept', label: 'Recommend accept', ranked: true },
  { value: 'maybe', label: 'Maybe', ranked: true },
  { value: 'reject', label: 'Recommend reject', ranked: false },
];

export const recommendationLabel = (value: Recommendation) =>
  RECOMMENDATIONS.find((item) => item.value === value)?.label ?? value;

/** proposalReviews/<admin uid>/<proposal key> */
export interface Review {
  /** The submitter's key, so the database rules can find the Proposal. */
  submitter: string;
  recommendation: Recommendation;
  /**
   * Orders this Admin's Proposals within the same recommendation, lowest (best) first. Fractions
   * let a drag save only the Proposal that moved. None on "reject", which isn't ranked.
   */
  rank?: number;
  comment?: string;
  by: string;
  at?: number;
}
export type Reviews = Record<string, Record<string, Review>>;

export const MAX_REVIEW_COMMENT = 2000;

/** One Admin's Review of a Proposal, as shown on the Results. */
export interface ReviewResult extends Review {
  /** Place among that Admin's Proposals with the same recommendation, from 1. */
  place?: number;
  outOf?: number;
}

/** A rank that puts an item at `index` of `ranks`, which are in order and don't include it. */
export function rankAt(ranks: number[], index: number): number {
  const before = ranks[index - 1];
  const after = ranks[index];
  if (before === undefined && after === undefined) return 1;
  if (before === undefined) return after - 1;
  if (after === undefined) return before + 1;
  return (before + after) / 2;
}

/** Everyone's Reviews by Proposal, each with its place in its Admin's ranking. */
export function reviewResults(reviews: Reviews): Record<string, ReviewResult[]> {
  const results: Record<string, ReviewResult[]> = {};
  for (const own of Object.values(reviews)) {
    for (const { value, ranked } of RECOMMENDATIONS) {
      const group = Object.entries(own)
        .filter(([, review]) => review.recommendation === value)
        .sort(([, a], [, b]) => (a.rank ?? 0) - (b.rank ?? 0));
      group.forEach(([key, review], i) => {
        (results[key] ??= []).push({
          ...review,
          ...(ranked && { place: i + 1, outOf: group.length }),
        });
      });
    }
  }
  for (const list of Object.values(results)) list.sort((a, b) => a.by.localeCompare(b.by));
  return results;
}

/**
 * Sorts strongest first: by the balance of recommendations (accept +1, maybe 0, reject −1, averaged),
 * then by how high the Admins who ranked it put it. Proposals nobody reviewed go last.
 */
export function compareResults(a: ReviewResult[] = [], b: ReviewResult[] = []): number {
  const mean = (values: number[]) => values.reduce((sum, n) => sum + n, 0) / values.length;
  const score = (list: ReviewResult[]) =>
    list.length
      ? mean(list.map((r) => ({ accept: 1, maybe: 0, reject: -1 })[r.recommendation]))
      : -2;
  // As a share of each Admin's list, so long and short lists count the same.
  const place = (list: ReviewResult[]) => {
    const ranked = list.filter((r) => r.place);
    return ranked.length ? mean(ranked.map((r) => (r.place - 0.5) / r.outOf)) : 1;
  };
  return score(b) - score(a) || place(a) - place(b);
}

/** e.g. "4 recommend accept · 1 maybe · 1 recommend reject". */
export function tally(list: ReviewResult[] = []): string {
  if (!list.length) return 'No reviews yet';
  return RECOMMENDATIONS.map(({ value, label }) => ({
    label: label.toLowerCase(),
    count: list.filter((review) => review.recommendation === value).length,
  }))
    .filter(({ count }) => count)
    .map(({ label, count }) => `${count} ${label}`)
    .join(' · ');
}

/**
 * Whether the Admin signed in with `email` would give this Proposal, so they neither review it nor
 * decide on it.
 */
export function isOwnProposal(
  email: string | null | undefined,
  submitterEmail: string,
  proposal: ProposalDetails,
) {
  const own = email?.trim().toLowerCase();
  return (
    !!own &&
    [submitterEmail, ...coSpeakersOf(proposal).map((person) => person.email)].some(
      (other) => other?.trim().toLowerCase() === own,
    )
  );
}

/** What a submitter sees about a Proposal; a Decision shows only once they've been emailed. */
export type PublicStatus = 'submitted' | 'accepted' | 'waitlisted' | 'notSelected';

export const PUBLIC_STATUS: Record<PublicStatus, string> = {
  submitted: 'Submitted',
  accepted: 'Accepted',
  waitlisted: 'Waitlisted',
  notSelected: 'Not selected',
};

export function publicStatus(decision: Decision | undefined): PublicStatus {
  if (!decision?.emailedAt) return decision?.waitlistEmailedAt ? 'waitlisted' : 'submitted';
  return decision.decision === 'rejected' ? 'notSelected' : decision.decision;
}

/** A Proposal as its submitter sees it. */
export type OwnProposal = Proposal & { status: PublicStatus };

/** What /api/proposals answers: the signed-in person's own details and Proposals. */
export interface ProposalState {
  email: string;
  /** Their details, once they've submitted something. */
  submitter?: SubmitterDetails;
  /** Oldest first, without the withdrawn ones. */
  proposals: OwnProposal[];
}

/** The most Proposals one person can have in at once. Withdrawing one makes room for another. */
export const MAX_PROPOSALS = 5;

/** The most one person can ever send, withdrawn ones included, since those are kept. */
export const MAX_PROPOSALS_EVER = 20;

/** Why someone who has sent `talks` can't submit another Proposal, or undefined if they can. */
export function submitProblem(talks: Record<string, Proposal> = {}): string | undefined {
  const all = Object.values(talks);
  if (all.filter((proposal) => !proposal.withdrawnAt).length >= MAX_PROPOSALS) {
    return `You can submit at most ${MAX_PROPOSALS} sessions. Withdraw one to submit another.`;
  }
  if (all.length >= MAX_PROPOSALS_EVER) {
    return "You've submitted and withdrawn too many sessions to add another. Email us instead.";
  }
  return undefined;
}

/** The same limits the speaker and session made from an accepted Proposal have. */
export const PROPOSAL_LIMITS = {
  name: SPEAKER_LIMITS.name,
  bio: SPEAKER_LIMITS.bio,
  company: SPEAKER_LIMITS.company,
  website: SPEAKER_LIMITS.website,
  linkedin: SPEAKER_LIMITS.linkedin,
  location: 100,
  work: 2000,
  title: SESSION_LIMITS.title,
  abstract: SESSION_LIMITS.description,
  notes: 2000,
} as const;

type TextField = keyof typeof PROPOSAL_LIMITS;

const FIELD_NAMES: Record<TextField, string> = {
  name: 'name',
  bio: 'bio',
  company: 'company',
  website: 'website',
  linkedin: 'LinkedIn link',
  location: 'location',
  work: 'speaking and other work',
  title: 'title',
  abstract: 'abstract',
  notes: 'notes',
};

const EMAIL = /^[^\s@/#$[\]]+@[^\s@/#$[\]]+\.[^\s@/#$[\]]+$/;

/** The co-speakers in a submission, trimmed, or why they can't be saved. */
function checkCoSpeakers(
  value: unknown,
  submitterEmail?: string,
): { coSpeakers: CoSpeaker[] } | { error: string } {
  const list = value ?? [];
  if (!Array.isArray(list)) return { error: 'Your co-speakers must be a list.' };
  if (list.length > MAX_CO_SPEAKERS) {
    return { error: `You can add at most ${MAX_CO_SPEAKERS} co-speakers.` };
  }
  const coSpeakers: CoSpeaker[] = [];
  const seen = new Set([submitterEmail?.trim().toLowerCase()]);
  for (const person of list) {
    const text = (field: string) =>
      typeof person?.[field] === 'string' ? person[field].trim() : '';
    const [name, email, bio] = [text('name'), text('email'), text('bio')];
    if (!name || name.length > PROPOSAL_LIMITS.name) {
      return { error: "Enter each co-speaker's name." };
    }
    if (!EMAIL.test(email) || email.length > 254) {
      return { error: `Enter a full email address for ${name}.` };
    }
    if (bio.length > PROPOSAL_LIMITS.bio) {
      return { error: `${name}'s bio can be at most ${PROPOSAL_LIMITS.bio} characters.` };
    }
    if (seen.has(email.toLowerCase())) {
      return { error: "Each co-speaker needs their own email address, and it can't be yours." };
    }
    seen.add(email.toLowerCase());
    coSpeakers.push({ name, email, ...(bio && { bio }) });
  }
  return { coSpeakers };
}

/** Whether a profile is a LinkedIn one, which is all a speaker's LinkedIn link should be. */
export const isLinkedIn = (address = '') =>
  URL.canParse(address) && /(^|\.)linkedin\.com$/i.test(new URL(address).hostname);

/** Text split at its web addresses, so those can be shown as links. */
export const splitLinks = (text = '') =>
  text
    .split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)])/i)
    .filter(Boolean)
    .map((part) => ({ text: part, link: /^https?:\/\//i.test(part) && URL.canParse(part) }));

const isWebAddress = (value: string) => /^https?:\/\/[^\s]+$/i.test(value) && URL.canParse(value);

/**
 * A submission from the form or a request, trimmed, with empty optional fields left out, or why it
 * can't be saved. Anything else in the request is ignored.
 */
export function checkSubmission(
  body: unknown,
  submitterEmail?: string,
): { submitter: SubmitterDetails; proposal: ProposalDetails } | { error: string } {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const text = {} as Record<TextField, string>;
  for (const field of Object.keys(PROPOSAL_LIMITS) as TextField[]) {
    const value = input[field] ?? '';
    if (typeof value !== 'string') return { error: `Your ${FIELD_NAMES[field]} must be text.` };
    text[field] = value.trim();
  }
  if (!text.title) return { error: 'Give your session a title.' };
  if (!text.abstract) return { error: 'Write an abstract for your session.' };
  if (!text.name) return { error: 'Enter your name.' };
  if (!text.bio) return { error: 'Write a short bio.' };
  if (!text.location) return { error: 'Enter where you live: your city, and state or country.' };
  if (!text.linkedin)
    return { error: 'Add your LinkedIn profile, or another that shows who you are.' };
  for (const field of Object.keys(PROPOSAL_LIMITS) as TextField[]) {
    if (text[field].length > PROPOSAL_LIMITS[field]) {
      return {
        error: `Your ${FIELD_NAMES[field]} can be at most ${PROPOSAL_LIMITS[field]} characters.`,
      };
    }
  }
  for (const field of ['website', 'linkedin'] as const) {
    if (text[field] && !isWebAddress(text[field])) {
      return { error: `Your ${FIELD_NAMES[field]} must be a full address, starting with https://` };
    }
  }
  const format = PROPOSAL_FORMATS.find((item) => item.value === input['format'])?.value;
  if (!format) return { error: 'Pick a session length.' };
  const checked = checkCoSpeakers(input['coSpeakers'], submitterEmail);
  if ('error' in checked) return checked;
  const { coSpeakers } = checked;
  const { name, bio, company, website, linkedin, location, work, title, abstract, notes } = text;
  return {
    submitter: {
      name,
      bio,
      ...(company && { company }),
      ...(website && { website }),
      linkedin,
      location,
      ...(work && { work }),
    },
    proposal: {
      title,
      abstract,
      format,
      ...(notes && { notes }),
      ...(coSpeakers.length && { coSpeakers }),
    },
  };
}

const bySubmitted = (a: Proposal, b: Proposal) => (a.submittedAt ?? 0) - (b.submittedAt ?? 0);

/** A person's stored Proposals as they see them (see ProposalState). */
export function proposalState(
  email: string,
  stored: Submitter | null,
  decisions?: SubmitterDecisions | null,
): ProposalState {
  if (!stored) return { email, proposals: [] };
  const { name, bio, company, website, linkedin, location, work } = stored;
  return {
    email,
    submitter: { name, bio, company, website, linkedin, location, work },
    proposals: Object.entries(stored.talks ?? {})
      .map(([$key, proposal]) => ({
        ...proposal,
        $key,
        status: publicStatus(decisions?.talks?.[$key]),
      }))
      .filter((proposal) => !proposal.withdrawnAt)
      .sort(bySubmitted),
  };
}

export type ProposalStatus = 'undecided' | Outcome | 'withdrawn';

/** One Proposal on the Admins' list. */
export interface ProposalRow {
  key: string;
  submitterKey: string;
  submitter: Submitter;
  proposal: Proposal;
  status: ProposalStatus;
  decision?: Decision;
  /** The speaker already made from this person, if any. */
  speaker?: string;
}

/** Everyone's Proposals, newest first, with what was decided. */
export function proposalRows(
  submitters: Record<string, Submitter>,
  decisions: Record<string, SubmitterDecisions>,
): ProposalRow[] {
  return Object.entries(submitters)
    .flatMap(([submitterKey, submitter]) =>
      Object.entries(submitter.talks ?? {}).map(([key, proposal]): ProposalRow => {
        const decided = decisions[submitterKey];
        const decision = decided?.talks?.[key];
        return {
          key,
          submitterKey,
          submitter,
          proposal,
          decision,
          speaker: decided?.speaker,
          // An accepted Proposal its submitter then withdrew needs an Admin to notice.
          status: proposal.withdrawnAt ? 'withdrawn' : (decision?.decision ?? 'undecided'),
        };
      }),
    )
    .sort((a, b) => bySubmitted(b.proposal, a.proposal));
}
