import {
  isLinkedIn,
  splitLinks,
  canChangeDecision,
  compareResults,
  isOwnProposal,
  publicStatus,
  rankAt,
  reviewResults,
  tally,
  type Review,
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
  linkedin: 'https://www.linkedin.com/in/ada',
  location: 'London, UK',
  title: 'Notes on the engine',
  abstract: 'What it can and cannot do.',
  format: 'talk',
};

describe('checkSubmission', () => {
  it('trims, and leaves out empty optional fields and anything unknown', () => {
    expect(checkSubmission({ ...form, company: ' ', published: true })).toEqual({
      submitter: {
        name: 'Ada Lovelace',
        bio: 'Writes programs.',
        linkedin: 'https://www.linkedin.com/in/ada',
        location: 'London, UK',
      },
      proposal: {
        title: 'Notes on the engine',
        abstract: 'What it can and cannot do.',
        format: 'talk',
      },
    });
  });

  it('needs a title, an abstract, a name, a bio and a known length', () => {
    for (const field of ['title', 'abstract', 'name', 'bio', 'format', 'linkedin', 'location']) {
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
  linkedin: 'https://www.linkedin.com/in/ada',
  location: 'London, UK',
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

describe('co-speakers', () => {
  const check = (coSpeakers: unknown) =>
    checkSubmission({ ...form, coSpeakers }, 'Ada@example.com');
  const grace = { name: 'Grace', email: 'grace@example.com' };

  it('keeps complete ones, trimmed', () => {
    expect(check([{ ...grace, name: ' Grace ', bio: '', admin: true }])).toMatchObject({
      proposal: { coSpeakers: [grace] },
    });
    expect(check([])).not.toHaveProperty('proposal.coSpeakers');
  });

  it('refuses incomplete, repeated, too many, and the submitter', () => {
    for (const list of [
      [{ name: 'Grace', email: 'grace' }],
      [{ name: '', email: 'grace@example.com' }],
      [grace, { ...grace, email: 'GRACE@example.com' }],
      [grace, { ...grace, email: 'b@example.com' }, { ...grace, email: 'c@example.com' }],
      [{ name: 'Ada', email: 'ada@example.com' }],
      'grace',
    ]) {
      expect(check(list)).toHaveProperty('error');
    }
  });
});

describe('reviews', () => {
  const review = (recommendation: Review['recommendation'], by: string, rank?: number): Review => ({
    submitter: 's',
    recommendation,
    by,
    rank,
  });

  it('puts a dragged proposal between its new neighbors', () => {
    expect(rankAt([], 0)).toBe(1);
    expect(rankAt([3, 4], 0)).toBeLessThan(3);
    expect(rankAt([3, 4], 1)).toBe(3.5);
    expect(rankAt([3, 4], 2)).toBeGreaterThan(4);
  });

  it('numbers accepts and maybes separately for each admin, and not rejects', () => {
    const results = reviewResults({
      a: { x: review('accept', 'a', 5), y: review('accept', 'a', 2), z: review('maybe', 'a', 9) },
      b: { x: review('reject', 'b') },
    });
    expect(results['x']).toMatchObject([{ place: 2, outOf: 2 }, { recommendation: 'reject' }]);
    expect(results['x'][1].place).toBeUndefined();
    expect(results['y'][0].place).toBe(1);
    expect(results['z'][0]).toMatchObject({ place: 1, outOf: 1 });
    expect(tally(results['x'])).toBe('1 recommend accept · 1 recommend reject');
  });

  it('sorts by recommendations, then rankings, with unreviewed last', () => {
    const results = reviewResults({
      a: { p: review('accept', 'a', 2), q: review('accept', 'a', 1), r: review('reject', 'a') },
    });
    const order = ['none', 'r', 'p', 'q'].sort((x, y) => compareResults(results[x], results[y]));
    expect(order).toEqual(['q', 'p', 'r', 'none']);
  });

  it("knows an admin's own proposals, including as a co-speaker", () => {
    const proposal = {
      title: 't',
      abstract: 'a',
      format: 'talk' as const,
      coSpeakers: [{ name: 'G', email: 'G@example.com' }],
    };
    expect(isOwnProposal('ada@example.com', 'Ada@example.com', proposal)).toBe(true);
    expect(isOwnProposal('g@example.com', 'ada@example.com', proposal)).toBe(true);
    expect(isOwnProposal('other@example.com', 'ada@example.com', proposal)).toBe(false);
    expect(isOwnProposal(null, 'ada@example.com', proposal)).toBe(false);
  });
});

describe('decisions', () => {
  it('shows submitters nothing until they have been emailed', () => {
    expect(publicStatus(undefined)).toBe('submitted');
    expect(publicStatus({ decision: 'rejected' })).toBe('submitted');
    expect(publicStatus({ decision: 'rejected', emailedAt: 1 })).toBe('notSelected');
    expect(publicStatus({ decision: 'accepted', waitlistEmailedAt: 1 })).toBe('waitlisted');
  });

  it('can change until emailing starts, or from the waitlist', () => {
    expect(canChangeDecision({ decision: 'accepted' })).toBe(true);
    expect(canChangeDecision({ decision: 'accepted', emailStartedAt: 1 })).toBe(false);
    expect(canChangeDecision({ decision: 'waitlisted', emailStartedAt: 1 })).toBe(false);
    expect(canChangeDecision({ decision: 'waitlisted', emailStartedAt: 1, emailedAt: 2 })).toBe(
      true,
    );
  });
});

describe('who submitted', () => {
  it('tells LinkedIn from other profiles', () => {
    expect(isLinkedIn('https://ca.linkedin.com/in/ada')).toBe(true);
    expect(isLinkedIn('https://notlinkedin.com/in/ada')).toBe(false);
    expect(isLinkedIn(undefined)).toBe(false);
  });

  it('finds the links in what they wrote', () => {
    const parts = splitLinks('Keynote: https://a.example/x?y=1.\njavascript:alert(1)');
    expect(parts.filter((part) => part.link).map((part) => part.text)).toEqual([
      'https://a.example/x?y=1',
    ]);
    expect(parts.map((part) => part.text).join('')).toContain('.\njavascript:alert(1)');
  });
});
