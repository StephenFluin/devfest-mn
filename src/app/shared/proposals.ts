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

/** What someone writes about the session they want to give. */
export interface ProposalDetails {
  title: string;
  abstract: string;
  format: ProposalFormat;
  /** For the organizers only: links to past talks, equipment, anything else. */
  notes?: string;
}

/** What someone writes about themselves, shared by all their Proposals. */
export interface SubmitterDetails {
  name: string;
  bio: string;
  company?: string;
  website?: string;
  linkedin?: string;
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

/** What an Admin decided about one Proposal. Submitters can't read these. */
export interface Decision {
  decision: 'accepted' | 'declined';
  /** The session made from it, once accepted. */
  session?: string;
  at?: number;
  by?: string;
}

/** proposalDecisions/<submitter key> */
export interface SubmitterDecisions {
  /** The speaker made from this person, once a Proposal of theirs was accepted. */
  speaker?: string;
  talks?: Record<string, Decision>;
}

/** What /api/proposals answers: the signed-in person's own details and Proposals. */
export interface ProposalState {
  email: string;
  /** Their details, once they've submitted something. */
  submitter?: SubmitterDetails;
  /** Oldest first, without the withdrawn ones. */
  proposals: Proposal[];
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
  title: 'title',
  abstract: 'abstract',
  notes: 'notes',
};

const isWebAddress = (value: string) => /^https?:\/\/[^\s]+$/i.test(value) && URL.canParse(value);

/**
 * A submission from the form or a request, trimmed, with empty optional fields left out, or why it
 * can't be saved. Anything else in the request is ignored.
 */
export function checkSubmission(
  body: unknown,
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
  const { name, bio, company, website, linkedin, title, abstract, notes } = text;
  return {
    submitter: {
      name,
      bio,
      ...(company && { company }),
      ...(website && { website }),
      ...(linkedin && { linkedin }),
    },
    proposal: { title, abstract, format, ...(notes && { notes }) },
  };
}

const bySubmitted = (a: Proposal, b: Proposal) => (a.submittedAt ?? 0) - (b.submittedAt ?? 0);

/** A person's stored Proposals as they see them (see ProposalState). */
export function proposalState(email: string, stored: Submitter | null): ProposalState {
  if (!stored) return { email, proposals: [] };
  const { name, bio, company, website, linkedin } = stored;
  return {
    email,
    submitter: { name, bio, company, website, linkedin },
    proposals: Object.entries(stored.talks ?? {})
      .map(([$key, proposal]) => ({ ...proposal, $key }))
      .filter((proposal) => !proposal.withdrawnAt)
      .sort(bySubmitted),
  };
}

export type ProposalStatus = 'undecided' | 'accepted' | 'declined' | 'withdrawn';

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
