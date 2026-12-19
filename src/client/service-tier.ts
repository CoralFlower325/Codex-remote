import type { ModelInfo } from './types';

export type SpeedChoice = 'follow' | 'standard' | 'fast';
export interface ComposerSpeed {
  choice: SpeedChoice;
  confirmed: string | null | undefined;
  desktop: string | null | undefined;
  onChange: (choice: SpeedChoice) => void | Promise<void>;
}

// A current catalog takes precedence even if the deprecated list is stale.
export function fastTier(model: ModelInfo | null | undefined) {
  const ids = Array.isArray(model?.serviceTiers)
    ? model.serviceTiers.map(tier => tier?.id) : model?.additionalSpeedTiers ?? [];
  if (ids.includes('priority')) return 'priority';
  return ids.includes('fast') ? 'fast' : undefined;
}

export function tierLabel(tier: string | null | undefined) {
  if (tier === undefined) return '尚未确认';
  if (tier === null || tier === 'default' || tier === 'standard') return '标准';
  return tier === 'priority' || tier === 'fast' ? '快速 Fast' : tier;
}

export function tierPatch(serviceTier: string | null | undefined) {
  return serviceTier === undefined ? {} : { serviceTier };
}

// New threads inherit by omission. On an existing thread omission means
// "leave unchanged", so restoring the directory default needs an explicit value.
export function resolveSpeed(choice: SpeedChoice, model: ModelInfo | null | undefined,
    current?: { desktop: string | null | undefined }) {
  if (choice === 'standard') return null;
  if (choice === 'follow' && !current) return undefined;
  if (choice === 'follow' && current?.desktop === undefined) throw new Error('尚未读取项目的默认速度，请稍后再试。');
  if (choice === 'follow' && current?.desktop === null) return null;
  const value = choice === 'fast' ? 'priority' : current?.desktop;
  if (value === 'default' || value === 'standard') return null;
  if (value === 'fast' || value === 'priority') {
    const id = fastTier(model);
    if (id) return id;
  }
  throw new Error('当前模型不支持所选速度，请选择标准或切换模型。');
}
