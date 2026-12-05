import { formChanged, mergeDraft, mergeDraftList } from './unsaved-changes';

describe('formChanged', () => {
  it('treats undefined, null, empty string, and false as equivalent empty values', () => {
    expect(
      formChanged(
        { name: 'Jane', company: undefined, published: false },
        { name: 'Jane', company: '', bio: null, published: undefined },
      ),
    ).toBe(false);
  });

  it('detects added, edited, and cleared fields', () => {
    expect(formChanged({ name: 'Jane' }, { name: 'Jane Doe' })).toBe(true);
    expect(formChanged({ name: 'Jane', company: 'Acme' }, { name: 'Jane', company: '' })).toBe(
      true,
    );
    expect(formChanged({ published: true }, { published: false })).toBe(true);
  });
});

describe('mergeDraft', () => {
  interface RecordItem {
    $key?: string;
    title?: string;
    description?: string;
    adminNotes?: string;
    published?: boolean;
    speakers?: Record<string, string>;
    images?: Record<string, string>;
  }

  it('returns undefined when nextBase is undefined, and a copy on initial load', () => {
    expect(mergeDraft(undefined, undefined, undefined)).toBeUndefined();
    const initial: RecordItem = { $key: 's1', title: 'Talk' };
    const draft = mergeDraft(undefined, undefined, initial);
    expect(draft).toEqual(initial);
    expect(draft).not.toBe(initial);
  });

  it('preserves unsaved edits while merging live updates to untouched fields', () => {
    // User opens session before adminNotes loads, edits title, then adminNotes and a speaker arrive.
    const prevBase: RecordItem = {
      $key: 's1',
      title: 'Old title',
      description: 'Old desc',
      adminNotes: '',
      speakers: { p1: 'sp1' },
    };
    const draft: RecordItem = { ...prevBase, title: 'Unsaved new title' };
    const nextBase: RecordItem = {
      $key: 's1',
      title: 'Old title',
      description: 'Old desc',
      adminNotes: 'Needs HDMI adapter',
      speakers: { p1: 'sp1', p2: 'sp2' },
    };

    const merged = mergeDraft(prevBase, draft, nextBase);
    expect(merged).toEqual({
      $key: 's1',
      title: 'Unsaved new title',
      description: 'Old desc',
      adminNotes: 'Needs HDMI adapter',
      speakers: { p1: 'sp1', p2: 'sp2' },
    });
    expect(formChanged(nextBase, merged)).toBe(true);
  });

  it('removes untouched fields that were deleted remotely (e.g., last speaker removed)', () => {
    const prevBase: RecordItem = { $key: 's1', title: 'Old', speakers: { p1: 'sp1' } };
    const draft: RecordItem = { ...prevBase, title: 'Edited' };
    const nextBase: RecordItem = { $key: 's1', title: 'Old' };

    const merged = mergeDraft(prevBase, draft, nextBase);
    expect(merged).toEqual({ $key: 's1', title: 'Edited' });
    expect(merged?.speakers).toBeUndefined();
  });

  it('preserves locally cleared fields across live updates', () => {
    const prevBase: RecordItem = {
      $key: 'sp1',
      title: 'Jane',
      description: 'Original bio',
      published: true,
      images: { i1: 'a.png' },
    };
    const draft: RecordItem = { ...prevBase, description: '', published: false };
    const nextBase: RecordItem = {
      ...prevBase,
      images: { i1: 'a.png', i2: 'b.png' },
    };

    const merged = mergeDraft(prevBase, draft, nextBase);
    expect(merged).toEqual({
      $key: 'sp1',
      title: 'Jane',
      description: '',
      published: false,
      images: { i1: 'a.png', i2: 'b.png' },
    });
  });

  it('preserves unsaved edits across multiple consecutive RTDB emissions', () => {
    const base1: RecordItem = { $key: 's1', title: 'Old', description: 'Desc' };
    const draft1: RecordItem = { ...base1, title: 'Draft v1' };
    const base2: RecordItem = { $key: 's1', title: 'Old', description: 'Desc', published: true };
    const draft2 = mergeDraft(base1, draft1, base2)!;
    draft2.title = 'Draft v2';
    const base3: RecordItem = {
      $key: 's1',
      title: 'Remote edit',
      description: 'Desc',
      published: true,
    };

    const draft3 = mergeDraft(base2, draft2, base3);
    expect(draft3?.title).toBe('Draft v2');
    expect(draft3?.published).toBe(true);
  });

  it('starts a fresh copy when switching to a different record key', () => {
    const prevBase: RecordItem = { $key: 's1', title: 'Session 1' };
    const draft: RecordItem = { $key: 's1', title: 'Edited 1' };
    const nextBase: RecordItem = { $key: 's2', title: 'Session 2' };

    expect(mergeDraft(prevBase, draft, nextBase)).toEqual({ $key: 's2', title: 'Session 2' });
  });

  it('becomes clean once a save echoes back with matching values', () => {
    const prevBase: RecordItem = { $key: 's1', title: 'Old' };
    const draft: RecordItem = { $key: 's1', title: 'Saved' };
    const nextBase: RecordItem = { $key: 's1', title: 'Saved' };

    const merged = mergeDraft(prevBase, draft, nextBase);
    expect(merged).toEqual(nextBase);
    expect(formChanged(nextBase, merged)).toBe(false);
  });
});

describe('mergeDraftList', () => {
  interface SessionItem {
    $key: string;
    title: string;
    description?: string;
    room?: string;
  }

  it('preserves unsaved edits on other sessions when one session is saved', () => {
    const s1: SessionItem = { $key: 's1', title: 'Talk 1', description: 'Desc 1', room: 'A' };
    const s2: SessionItem = { $key: 's2', title: 'Talk 2', description: 'Desc 2', room: 'B' };

    const drafts = [
      { ...s1, title: 'Talk 1 updated' },
      { ...s2, title: 'Talk 2 unsaved', description: 'Work in progress' },
    ];
    // Session 1 save echoes back; Session 2 is unchanged in RTDB (except room updated by admin).
    const nextBases: SessionItem[] = [
      { ...s1, title: 'Talk 1 updated' },
      { ...s2, room: 'Auditorium' },
    ];

    const merged = mergeDraftList([s1, s2], drafts, nextBases);
    expect(merged).toEqual([
      { $key: 's1', title: 'Talk 1 updated', description: 'Desc 1', room: 'A' },
      {
        $key: 's2',
        title: 'Talk 2 unsaved',
        description: 'Work in progress',
        room: 'Auditorium',
      },
    ]);
    expect(formChanged(nextBases[0], merged[0])).toBe(false);
    expect(formChanged(nextBases[1], merged[1])).toBe(true);
  });

  it('matches items by $key when items are added or reordered', () => {
    const s1: SessionItem = { $key: 's1', title: 'Talk 1' };
    const s2: SessionItem = { $key: 's2', title: 'Talk 2' };
    const s3: SessionItem = { $key: 's3', title: 'Talk 3' };

    const drafts = [{ ...s1, title: 'Edited 1' }, { ...s2 }];
    const merged = mergeDraftList([s1, s2], drafts, [s3, s2, s1]);

    expect(merged).toEqual([
      { $key: 's3', title: 'Talk 3' },
      { $key: 's2', title: 'Talk 2' },
      { $key: 's1', title: 'Edited 1' },
    ]);
  });
});
