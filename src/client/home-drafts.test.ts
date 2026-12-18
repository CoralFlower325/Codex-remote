import { describe, expect, it } from 'vitest';
import { createComposerDrafts } from './composer-drafts';
import { homeDraftKey, homeProject, moveHomeDraft } from './home-drafts';

const target = { projectId: 'a', cwd: '/a/second' };
const key = homeDraftKey(target);
const image = { id: 'synthetic', url: '/api/image', name: 'photo' };

describe('new-chat delivery scope', () => {
  it('does not reassign a draft when its root disappears or a different project owns that path', () => {
    const project = { id: 'a', name: 'A', roots: [{ path: '/a/first' }] };
    expect(homeProject(target, [project, { ...project, id: 'b', roots: [{ path: target.cwd }] }])).toBeUndefined();
    expect(homeDraftKey({ ...target, cwd: '/a/first' })).not.toBe(key);
    expect(homeDraftKey({ ...target, projectId: 'b' })).not.toBe(key);
    expect(homeDraftKey({ ...target, cwd: '/a/second/' })).toBe(key);
  });

  it('requires an explicit move, preserves both drafts on conflicts and moves text and attachments together', () => {
    const drafts = createComposerDrafts();
    const a = drafts.open(key), b = drafts.open('home');
    a.update(d => ({ ...d, text: 'first', attachments: [image] }));
    expect(b.get().text).toBe('');
    b.update(d => ({ ...d, text: 'other' }));
    expect(() => moveHomeDraft(drafts, key, 'home')).toThrow();
    expect(b.get().text).toBe('other');
    expect(a.get().text).toBe('first');
    b.update(d => ({ ...d, text: '' }));
    moveHomeDraft(drafts, key, 'home');
    expect(b.get()).toMatchObject({ text: 'first', attachments: [image] });
    expect(a.get()).toMatchObject({ text: '', attachments: [] });
  });
});
