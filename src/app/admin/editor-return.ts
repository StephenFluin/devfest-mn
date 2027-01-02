/** Where an editor's Back, Cancel, and save go. */
export interface EditorReturn {
  path: string;
  label: string;
}

/** Admin pages that open an editor and want to come back. */
const PAGES: Record<string, string> = {
  '/admin/speakers': 'Back to speakers',
  '/admin/sessions': 'Back to sessions',
  '/admin/schedule': 'Back to schedule',
  '/admin/proposals/results': 'Back to results',
};

/**
 * Where an editor goes back to: the page that opened it, which passes its path as `returnTo` in the
 * link's state, or the admin's own list. A speaker's or session's public page can be one too, from
 * its Edit link.
 */
export function editorReturn(state: unknown, list: keyof typeof PAGES & string): EditorReturn {
  const from = (state as { returnTo?: unknown } | null)?.returnTo;
  if (typeof from === 'string') {
    if (Object.hasOwn(PAGES, from)) return { path: from, label: PAGES[from] };
    if (/^\/(speakers|schedule)\/[^/]/.test(from)) return { path: from, label: 'Back to the page' };
  }
  return { path: list, label: PAGES[list] };
}

/** After deleting, a public page about what's gone is no place to go back to. */
export const afterDelete = (back: EditorReturn, list: string) =>
  back.path.startsWith('/admin/') ? back.path : list;
