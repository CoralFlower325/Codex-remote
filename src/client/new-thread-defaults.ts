import type { ModelInfo } from './types';
import { modelDisplayName, reasoningLabel } from './workspace-model';
import type { ThreadSettingsPatch } from './remote-contracts';

import { collaborationMode } from './slash-commands';
import type { DesktopModelDefaults } from '../shared/project-settings';
export { EMPTY_DESKTOP_MODEL_DEFAULTS, desktopModelDefaultsFromConfig, type DesktopModelDefaults } from '../shared/project-settings';

export function newThreadOverrides(
  explicitModel: string,
  explicitEffort: string
): ThreadSettingsPatch {
  return {
    ...(explicitModel ? { model: explicitModel } : {}),
    ...(explicitEffort ? { effort: explicitEffort } : {})
  };
}

export function newThreadEffortSelection(requested: string, defaults: DesktopModelDefaults): string {
  return requested === defaults.reasoningEffort ? '' : requested;
}

export function newThreadModelSelection(
  requested: string, effort: string, defaults: DesktopModelDefaults
): { model: string; effort: string } {
  if (!requested || requested === defaults.model) return { model: '', effort: '' };
  return { model: requested, effort };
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

export function newThreadSettings(mode: 'default' | 'plan', model: string, effort: string, defaults: DesktopModelDefaults): ThreadSettingsPatch {
  const overrides = newThreadOverrides(model, effort);
  if (mode === 'default') return overrides;
  const planModel = model || defaults.model;
  if (!planModel) throw new Error('请先选择可用模型。');
  return { ...overrides, collaborationMode: collaborationMode('plan', planModel, effort || defaults.reasoningEffort) };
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
