import type { ModelInfo } from './types';
import { modelDisplayName, reasoningLabel } from './workspace-model';
import type { ThreadSettingsPatch } from './remote-contracts';

export interface DesktopModelDefaults {
  model: string | null;
  reasoningEffort: string | null;
  serviceTier?: string | null;
}
export const EMPTY_DESKTOP_MODEL_DEFAULTS: DesktopModelDefaults = {
  model: null,
  reasoningEffort: null
};

export function desktopModelDefaultsFromConfig(value: unknown): DesktopModelDefaults {
  if (!value || typeof value !== 'object') return EMPTY_DESKTOP_MODEL_DEFAULTS;
  const config = value as Record<string, unknown>;
  return {
    model: boundedConfigString(config.model),
    reasoningEffort: boundedConfigString(config.reasoningEffort ?? config.model_reasoning_effort),
    ...('serviceTier' in config || 'service_tier' in config
      ? { serviceTier: boundedConfigString('serviceTier' in config ? config.serviceTier : config.service_tier) } : {})
  };
}
export function newThreadOverrides(
  explicitModel: string,
  explicitEffort: string
): ThreadSettingsPatch {
  return {
    ...(explicitModel ? { model: explicitModel } : {}),
    ...(explicitEffort ? { effort: explicitEffort } : {})
  };
}

export function newThreadSelection(
  explicitModel: string,
  explicitEffort: string,
  requestedModel: string,
  requestedEffort: string,
  desktopDefaults: DesktopModelDefaults
): { model: string; effort: string } {
  const model = !requestedModel || requestedModel === desktopDefaults.model ? '' : requestedModel;
  const effort = !requestedEffort || requestedEffort === desktopDefaults.reasoningEffort ? '' : requestedEffort;
  const inheriting = !model;
  return {
    model,
    effort: inheriting && explicitModel ? '' : effort
  };
}

export function newThreadModelLabel(
  models: ModelInfo[],
  explicitModel: string,
  desktopDefaults: DesktopModelDefaults,
  loading = false
): string {
  if (!explicitModel && loading) return '跟随桌面 · 读取中';
  if (explicitModel) return modelDisplayName(models, explicitModel);
  if (!explicitModel && !desktopDefaults.model) return '跟随桌面';
  return `跟随桌面 · ${modelDisplayName(models, desktopDefaults.model)}`;
}

export function newThreadControlModelLabel(
  models: ModelInfo[],
  explicitModel: string,
  desktopDefaults: DesktopModelDefaults,
  loading = false
): string {
  const label = newThreadModelLabel(models, explicitModel, desktopDefaults, loading);
  return explicitModel ? label : '桌面继承';
}

export function newThreadEffortLabel(
  models: ModelInfo[],
  explicitEffort: string,
  explicitModel: string,
  desktopDefaults: DesktopModelDefaults,
  loading = false
): string {
  if (!explicitEffort && loading) return '跟随桌面 · 读取中';
  if (explicitEffort) {
    const effortModel = models.find(entry => entry.model === (explicitModel || desktopDefaults.model) ||
      entry.id === (explicitModel || desktopDefaults.model));
    const known = reasoningLabel(effortModel, explicitEffort);
    return known === explicitEffort ? fallbackEffortLabel(explicitEffort) : known;
  }
  if (!desktopDefaults.model) {
    return desktopDefaults.reasoningEffort
      ? `跟随桌面 · ${fallbackEffortLabel(desktopDefaults.reasoningEffort)}`
      : '跟随桌面';
  }
  if (!desktopDefaults.reasoningEffort) return '跟随桌面';
  const effort = reasoningLabel(
    models.find(entry => entry.model === desktopDefaults.model || entry.id === desktopDefaults.model),
    desktopDefaults.reasoningEffort
  );
  return `跟随桌面 · ${effort}`;
}

function boundedConfigString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= 256 ? text : null;
}

function fallbackEffortLabel(value: string): string {
  return {
    none: '无',
    minimal: '极低',
    low: '轻度',
    medium: '中',
    high: '高',
    xhigh: '极高',
    max: 'Max',
    ultra: 'Ultra'
  }[value] ?? value;
}
