export type ComposerKeyboardAction =
  | 'newline'
  | 'dismiss-slash'
  | 'move-up'
  | 'move-down'
  | 'complete-slash'
  | 'choose-slash'
  | 'submit'
  | 'none';

export interface ComposerKeyboardInput {
  layout: 'desktop' | 'mobile';
  key: string;
  shiftKey: boolean;
  slashOpen: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

export function composerKeyboardAction(input: ComposerKeyboardInput): ComposerKeyboardAction {
  if (input.isComposing || input.keyCode === 229) return 'none';
  if (input.slashOpen) {
    if (input.key === 'Escape') return 'dismiss-slash';
    if (input.key === 'ArrowDown') return 'move-down';
    if (input.key === 'ArrowUp') return 'move-up';
    if (input.key === 'Tab') return input.shiftKey ? 'none' : 'complete-slash';
    if (input.layout === 'desktop' && input.key === 'Enter' && !input.shiftKey) return 'choose-slash';
  }
  if (input.key === 'Enter') return input.layout === 'desktop' && !input.shiftKey ? 'submit' : 'newline';
  return 'none';
}
