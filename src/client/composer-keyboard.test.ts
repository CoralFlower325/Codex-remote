import { describe, expect, it } from 'vitest';
import { composerKeyboardAction } from './composer-keyboard';

describe('composer keyboard behavior', () => {
  it('keeps plain Enter and Shift+Enter as real newlines', () => {
    expect(composerKeyboardAction({ layout: 'mobile', key: 'Enter', shiftKey: false, slashOpen: false })).toBe('newline');
    expect(composerKeyboardAction({ layout: 'mobile', key: 'Enter', shiftKey: true, slashOpen: false })).toBe('newline');
  });

  it('does not interfere with IME composition', () => {
    for (const layout of ['desktop', 'mobile'] as const) {
      expect(composerKeyboardAction({ layout, key: 'Enter', shiftKey: false, slashOpen: true, isComposing: true })).toBe('none');
      expect(composerKeyboardAction({ layout, key: 'Enter', shiftKey: false, slashOpen: true, keyCode: 229 })).toBe('none');
    }
  });

  it('keeps slash-menu navigation on non-text keys without turning Enter into send', () => {
    expect(composerKeyboardAction({ layout: 'mobile', key: 'ArrowDown', shiftKey: false, slashOpen: true })).toBe('move-down');
    expect(composerKeyboardAction({ layout: 'mobile', key: 'ArrowUp', shiftKey: false, slashOpen: true })).toBe('move-up');
    expect(composerKeyboardAction({ layout: 'mobile', key: 'Escape', shiftKey: false, slashOpen: true })).toBe('dismiss-slash');
    expect(composerKeyboardAction({ layout: 'mobile', key: 'Tab', shiftKey: false, slashOpen: true })).toBe('complete-slash');
    expect(composerKeyboardAction({ layout: 'desktop', key: 'Tab', shiftKey: true, slashOpen: true })).toBe('none');
    expect(composerKeyboardAction({ layout: 'mobile', key: 'Enter', shiftKey: false, slashOpen: true })).toBe('newline');
  });

  it('preserves desktop sending and slash selection while Shift+Enter adds a line', () => {
    expect(composerKeyboardAction({ layout: 'desktop', key: 'Enter', shiftKey: false, slashOpen: false })).toBe('submit');
    expect(composerKeyboardAction({ layout: 'desktop', key: 'Enter', shiftKey: false, slashOpen: true })).toBe('choose-slash');
    expect(composerKeyboardAction({ layout: 'desktop', key: 'Enter', shiftKey: true, slashOpen: true })).toBe('newline');
  });
});
