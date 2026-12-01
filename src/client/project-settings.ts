import { EMPTY_DESKTOP_MODEL_DEFAULTS, type ProjectSettingsResponse } from '../shared/project-settings';
import type { PermissionView } from './remote-contracts';

export interface ScopedPermissions extends PermissionView { permissionCwd: string | null }

export const noPermissions: ScopedPermissions = {
  permissionCwd: null, permissionProfiles: [], defaultPermissionProfile: null,
  desktopModelDefaults: EMPTY_DESKTOP_MODEL_DEFAULTS, desktopModelDefaultsLoading: false
};

export function permissionsForCwd(state: ScopedPermissions, cwd?: string): ScopedPermissions {
  return state.permissionCwd === (cwd ?? '') ? state : noPermissions;
}

export function readingPermissions(state: ScopedPermissions, cwd?: string): ScopedPermissions {
  const previous = permissionsForCwd(state, cwd);
  return { ...previous, permissionCwd: cwd ?? '', desktopModelDefaultsLoading: previous === noPermissions || previous.desktopModelDefaultsLoading };
}

export function receivedPermissions(response: ProjectSettingsResponse, cwd?: string): ScopedPermissions {
  return { permissionCwd: cwd ?? '', permissionProfiles: response.data, defaultPermissionProfile: response.defaultProfile,
    desktopModelDefaults: response.defaults ?? EMPTY_DESKTOP_MODEL_DEFAULTS, desktopModelDefaultsLoading: false };
}

export type PermissionChoice = { cwd: string; id: string };
export function chosenPermission(choice: PermissionChoice | null, view: PermissionView, cwd?: string): string {
  return choice && choice.cwd === (cwd ?? '') && view.permissionProfiles.some(p => p.id === choice.id && p.allowed)
    ? choice.id : '';
}
