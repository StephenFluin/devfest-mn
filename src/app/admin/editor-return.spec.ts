import { afterDelete, editorReturn } from './editor-return';

describe('editorReturn', () => {
  it('goes back to the page that opened the editor', () => {
    expect(editorReturn({ returnTo: '/admin/schedule' }, '/admin/sessions').path).toBe(
      '/admin/schedule',
    );
    expect(editorReturn({ returnTo: '/speakers/a/ada' }, '/admin/speakers').path).toBe(
      '/speakers/a/ada',
    );
  });

  it('goes to the admin list when opened any other way', () => {
    const list = { path: '/admin/speakers', label: 'Back to speakers' };
    for (const state of [null, {}, { returnTo: 'https://example.com' }, { returnTo: 'toString' }]) {
      expect(editorReturn(state, '/admin/speakers')).toEqual(list);
    }
  });

  it("doesn't go back to the page of something deleted", () => {
    const from = (returnTo: string) => editorReturn({ returnTo }, '/admin/speakers');
    expect(afterDelete(from('/speakers/a/ada'), '/admin/speakers')).toBe('/admin/speakers');
    expect(afterDelete(from('/admin/schedule'), '/admin/speakers')).toBe('/admin/schedule');
  });
});
