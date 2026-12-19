import { describe, expect, it } from 'vitest';
import { fastTier, resolveSpeed, tierPatch, tierLabel } from './service-tier';
import { desktopModelDefaultsFromConfig, newThreadSelection } from './new-thread-defaults';
import type { ModelInfo } from './types';

const model: ModelInfo = { id: 'm', model: 'm', displayName: 'Example', description: '',
  hidden: false, isDefault: false, serviceTiers: [{ id: 'priority' }], additionalSpeedTiers: ['fast'] };

describe('composer speed and independent reasoning level', () => {
  it('prefers the declared native id and never treats an empty modern list as a legacy list', () => {
    expect(fastTier(model)).toBe('priority');
    expect(fastTier({ ...model, serviceTiers: [] })).toBeUndefined();
    const { serviceTiers: _, ...legacy } = model;
    expect(fastTier(legacy)).toBe('fast');
    expect(() => resolveSpeed('fast', { ...model, serviceTiers: [] })).toThrow();
  });

  it('leaves a new chat inherited but explicitly clears a selected tier on standard', () => {
    expect(tierPatch(resolveSpeed('follow', model))).toStrictEqual({});
    expect(tierPatch(resolveSpeed('standard', model))).toStrictEqual({ serviceTier: null });
    expect(tierPatch(resolveSpeed('fast', model))).toEqual({ serviceTier: 'priority' });
  });

  it('restores the directory setting on saved threads without guessing the tier when offline', () => {
    expect(resolveSpeed('follow', model, { desktop: null })).toBeNull();
    expect(resolveSpeed('follow', model, { desktop: 'fast' })).toBe('priority');
    expect(() => resolveSpeed('follow', model, { desktop: undefined })).toThrow();
    expect(tierLabel(undefined)).not.toBe(tierLabel(null));
  });

  it('reads projected defaults, allowing an effort change without a new model', () => {
    const defaults = desktopModelDefaultsFromConfig({ model: 'm', reasoningEffort: 'high', serviceTier: null });
    expect(defaults).toEqual({ model: 'm', reasoningEffort: 'high', serviceTier: null });
    expect(newThreadSelection('', '', '', 'low', defaults)).toEqual({ model: '', effort: 'low' });
  });
});
