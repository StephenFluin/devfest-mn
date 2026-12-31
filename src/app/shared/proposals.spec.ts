import {
  checkSubmission,
  PROPOSAL_LIMITS,
  proposalRows,
  proposalState,
  submitProblem,
  type Submitter,
} from './proposals';

const form = {
  name: ' Ada Lovelace ',
  bio: 'Writes programs.',
  title: 'Notes on the engine',
  abstract: 'What it can and cannot do.',
  format: 'talk',
};

describe('checkSubmission', () => {
  it('trims, and leaves out empty optional fields and anything unknown', () => {
    expect(checkSubmission({ ...form, company: ' ', published: true })).toEqual({
      submitter: { name: 'Ada Lovelace', bio: 'Writes programs.' },
      proposal: {
        title: 'Notes on the engine',
        abstract: 'What it can and cannot do.',
        format: 'talk',
      },
    });
  });

  it('needs a title, an abstract, a name, a bio and a known length', () => {
    for (const field of ['title', 'abstract', 'name', 'bio', 'format']) {
      expect(checkSubmission({ ...form, [field]: '' })).toHaveProperty('error');
    }
    expect(checkSubmission({ ...form, format: 'keynote' })).toHaveProperty('error');
    expect(checkSubmission(null)).toHaveProperty('error');
  });

  it('refuses text that is too long, or is not text', () => {
    const title = 'x'.repeat(PROPOSAL_LIMITS.title);
    expect(checkSubmission({ ...form, title })).not.toHaveProperty('error');
    expect(checkSubmission({ ...form, title: title + 'x' })).toHaveProperty('error');
    expect(checkSubmission({ ...form, notes: { a: 1 } })).toHaveProperty('error');
  });

  it('only takes web addresses as links', () => {
    expect(checkSubmission({ ...form, website: 'https://example.com/a' })).not.toHaveProperty(
      'error',
    );
    expect(checkSubmission({ ...form, website: 'javascript:alert(1)' })).toHaveProperty('error');
    expect(checkSubmission({ ...form, linkedin: 'example.com' })).toHaveProperty('error');
  });
});

const ada: Submitter = {
  email: 'ada@example.com',
  name: 'Ada',
  bio: 'Bio',
  talks: {
    second: { title: 'Second', abstract: 'b', format: 'talk', submittedAt: 2 },
    first: { title: 'First', abstract: 'a', format: 'talk', submittedAt: 1 },
    gone: { title: 'Gone', abstract: 'c', format: 'talk', submittedAt: 3, withdrawnAt: 4 },
  },
};

describe('submitProblem', () => {
  const talks = (count: number, withdrawnAt?: number) =>
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        `${withdrawnAt ? 'w' : 't'}${i}`,
        { title: 'T', abstract: 'a', format: 'talk' as const, withdrawnAt },
      ]),
    );

  it('allows five at once, not counting withdrawn ones', () => {
    expect(submitProblem()).toBeUndefined();
    expect(submitProblem({ ...talks(4), ...talks(3, 1) })).toBeUndefined();
    expect(submitProblem(talks(5))).toContain('at most 5');
  });

  it('stops someone who keeps submitting and withdrawing', () => {
    expect(submitProblem(talks(20, 1))).toBeDefined();
  });
});

describe('proposalState', () => {
  it('lists what someone submitted, oldest first, without what they withdrew', () => {
    const state = proposalState(ada.email, ada);
    expect(state.proposals.map((proposal) => proposal.$key)).toEqual(['first', 'second']);
    expect(state.submitter?.name).toBe('Ada');
  });

  it('is empty for someone who has not submitted anything', () => {
    expect(proposalState('b@example.com', null)).toEqual({ email: 'b@example.com', proposals: [] });
  });
});

describe('proposalRows', () => {
  it('lists every proposal, newest first, with its status', () => {
    const rows = proposalRows(
      { ada },
      {
        ada: {
          speaker: 's1',
          talks: { first: { decision: 'accepted', session: 'x' }, gone: { decision: 'accepted' } },
        },
      },
    );
    expect(rows.map((row) => [row.key, row.status])).toEqual([
      ['gone', 'withdrawn'],
      ['second', 'undecided'],
      ['first', 'accepted'],
    ]);
    expect(rows[1].speaker).toBe('s1');
  });
});
