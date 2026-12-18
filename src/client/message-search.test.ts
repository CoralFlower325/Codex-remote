import { expect, it } from 'vitest';
import { loadedMessageMatches } from './message-search';
import { outlineMessages } from '../shared/thread-outline';
import type { ThreadItem } from './types';

it('finds late text at the reply and keeps tooling, metadata and hidden content out of body results', () => {
  const items: ThreadItem[] = [
    { id: 'input', type: 'userMessage', turnId: 't', content: [{ type: 'text',
      text: '# Files mentioned by the user:\n## needle: /private\n## My request:\nCheck this.' }] },
    { id: 'hidden', type: 'reasoning', turnId: 't', summary: ['needle'], content: ['needle'] },
    { id: 'partial', type: 'agentMessage', turnId: 't', phase: 'partial_answer', text: 'needle' },
    { id: 'response', type: 'agentMessage', turnId: 't', text: 'Long response. '.repeat(100) + 'Needle.' }
  ];
  expect(outlineMessages(items.filter(item => item.type === 'userMessage' || item.type === 'agentMessage')).at(-1)?.reply).not.toContain('Needle');
  expect(loadedMessageMatches(items, 'needle').map(hit => hit.entry.itemId)).toEqual(['response']);
  expect(loadedMessageMatches(items, 'check').map(hit => hit.entry.itemId)).toEqual(['input']);
});
