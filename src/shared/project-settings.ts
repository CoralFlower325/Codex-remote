import type { PermissionProfile } from './permissions.js';

// config/read uses native snake_case fields. The HTTP boundary exposes only these fields.
export interface DesktopModelDefaults {
  model: string | null;
  reasoningEffort: string | null;
}

export interface ProjectSettingsResponse {
  data: PermissionProfile[];
  defaultProfile: string | null;
  defaults: DesktopModelDefaults;
}

export const EMPTY_DESKTOP_MODEL_DEFAULTS: DesktopModelDefaults = { model: null, reasoningEffort: null };

export function desktopModelDefaultsFromConfig(value: unknown): DesktopModelDefaults {
  if (!value || typeof value !== 'object') return EMPTY_DESKTOP_MODEL_DEFAULTS;
  const config = value as Record<string, unknown>;
  return { model: boundedString(config.model), reasoningEffort: boundedString(config.model_reasoning_effort) };
}

function boundedString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= 256 ? text : null;
}
