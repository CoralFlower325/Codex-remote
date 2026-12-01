import { describe, expect, it } from 'vitest';
import { chosenPermission, noPermissions, permissionsForCwd, readingPermissions, receivedPermissions } from './project-settings';
import { newThreadSettings, newThreadEffortSelection, newThreadModelSelection } from './new-thread-defaults';

describe('scoped project settings', () => {
  const a = receivedPermissions({ data: [{ id: 'only-a', allowed: true }], defaultProfile: 'only-a',
    defaults: { model: 'model-a', reasoningEffort: 'high' } }, '/a');

  it('never exposes a prior directory while the next read is pending, failed or not yet started', () => {
    const choice = { cwd: '/a', id: 'only-a' };
    expect(chosenPermission(choice, a, '/a')).toBe('only-a');
    expect(permissionsForCwd(a, '/b')).toBe(noPermissions);
    const pending = readingPermissions(a, '/b');
    expect(pending).toMatchObject({ permissionProfiles: [], defaultPermissionProfile: null, desktopModelDefaultsLoading: true,
      desktopModelDefaults: { model: null, reasoningEffort: null } });
    expect(chosenPermission(choice, pending, '/b')).toBe('');
    expect(permissionsForCwd({ ...pending, desktopModelDefaultsLoading: false }, '/b').permissionProfiles).toEqual([]);
    expect(chosenPermission(null, a, '/a')).toBe('');
    expect(chosenPermission(choice, { ...a, permissionProfiles: [] }, '/a')).toBe('');
    expect(readingPermissions(a, '/a')).toEqual(a);
  });

  it('keeps normal inheritance sparse and sends the same explicit or effective PLAN settings', () => {
    const defaults = a.desktopModelDefaults;
    expect(newThreadSettings('default', '', '', defaults)).toEqual({});
    expect(newThreadEffortSelection('low', defaults)).toBe('low');
    expect(newThreadModelSelection('', 'low', defaults)).toEqual({ model: '', effort: '' });
    expect(newThreadSettings('default', '', 'low', defaults)).toEqual({ effort: 'low' });
    expect(newThreadSettings('plan', 'model-b', 'low', defaults)).toMatchObject({ model: 'model-b', effort: 'low',
      collaborationMode: { mode: 'plan', settings: { model: 'model-b', reasoning_effort: 'low' } } });
    expect(newThreadSettings('plan', '', '', defaults)).toEqual({ collaborationMode: { mode: 'plan',
      settings: { model: 'model-a', reasoning_effort: 'high', developer_instructions: null } } });
    expect(() => newThreadSettings('plan', '', '', noPermissions.desktopModelDefaults)).toThrow();
  });
});
