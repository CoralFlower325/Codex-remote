import { describe, expect, it } from 'vitest';

import {
  EMPTY_DESKTOP_MODEL_DEFAULTS,
  desktopModelDefaultsFromConfig,
  newThreadEffortLabel,
  newThreadControlModelLabel,
  newThreadModelLabel,
  newThreadOverrides,
  newThreadSelection
} from './new-thread-defaults';
import type { ModelInfo } from './types';

const models: ModelInfo[] = [
  {
    id: 'review',
    model: 'codex-auto-review',
    displayName: 'Codex Auto Review',
    description: 'first catalog entry',
    isDefault: false,
    hidden: false
  },
  {
    id: 'sol',
    model: 'gpt-6.1-sol',
    displayName: 'Sol',
    description: 'project model',
    isDefault: true,
    hidden: false,
    supportedReasoningEfforts: [
      { reasoningEffort: 'low', description: 'fast' },
      { reasoningEffort: 'high', description: 'thorough' }
    ]
  }
];

describe('desktop new-thread defaults', () => {
  it('reads only the bounded model fields returned by config/read', () => {
    expect(desktopModelDefaultsFromConfig({
      model: ' gpt-6.1-sol ',
      model_reasoning_effort: ' high ',
      developer_instructions: 'must not be projected',
      model_provider: 'private'
    })).toEqual({ model: 'gpt-6.1-sol', reasoningEffort: 'high' });
  });

  it('fails closed for absent or malformed config values', () => {
    expect(desktopModelDefaultsFromConfig(undefined)).toBe(EMPTY_DESKTOP_MODEL_DEFAULTS);
    expect(desktopModelDefaultsFromConfig({ model: 42, model_reasoning_effort: '' }))
      .toStrictEqual(EMPTY_DESKTOP_MODEL_DEFAULTS);
  });

  it('keeps inherited values separate from explicit user overrides', () => {
    const defaults = { model: 'gpt-6.1-sol', reasoningEffort: 'high' };
    expect(newThreadOverrides('', '')).toEqual({});
    expect(newThreadOverrides('gpt-6.1-sol', '')).toEqual({ model: 'gpt-6.1-sol' });
    expect(newThreadOverrides('', 'low')).toEqual({ effort: 'low' });
  });

  it('clears stale effort when switching back to the inherited model', () => {
    const defaults = { model: 'gpt-6.1-sol', reasoningEffort: 'high' };
    expect(newThreadSelection('codex-auto-review', 'low', 'gpt-6.1-sol', 'low', defaults))
      .toEqual({ model: '', effort: '' });
    expect(newThreadSelection('codex-auto-review', 'low', '', 'low', defaults))
      .toEqual({ model: '', effort: '' });
    expect(newThreadSelection('codex-auto-review', 'low', 'gpt-6.1-sol', 'high', defaults))
      .toEqual({ model: '', effort: '' });
  });

  it('shows the actual inherited model rather than the catalog first item', () => {
    const defaults = { model: 'gpt-6.1-sol', reasoningEffort: 'high' };
    expect(newThreadModelLabel(models, '', defaults)).toBe('跟随桌面 · 6.1 Sol');
    expect(newThreadModelLabel(models, 'codex-auto-review', defaults)).toBe('Codex Auto Review');
    expect(newThreadModelLabel(models, '', EMPTY_DESKTOP_MODEL_DEFAULTS)).toBe('跟随桌面');
    expect(newThreadControlModelLabel(models, '', defaults)).toBe('桌面继承');
    expect(newThreadControlModelLabel(models, '', EMPTY_DESKTOP_MODEL_DEFAULTS, true)).toBe('桌面继承');
    expect(newThreadEffortLabel(models, '', '', defaults)).toBe('跟随桌面 · 高');
    expect(newThreadEffortLabel(models, 'low', '', defaults)).toBe('轻度');
    expect(newThreadEffortLabel(models, 'high', 'codex-auto-review', defaults)).toBe('高');
    expect(newThreadEffortLabel(models, '', '', EMPTY_DESKTOP_MODEL_DEFAULTS)).toBe('跟随桌面');
    expect(newThreadEffortLabel(models, '', '', { model: null, reasoningEffort: 'high' })).toBe('跟随桌面 · 高');
  });
});
