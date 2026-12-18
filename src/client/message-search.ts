import { heartbeatResponseText, parseHeartbeatPrompt } from '../shared/heartbeat';
import { userMessageText } from '../shared/user-message';
import { itemKey } from './remote-state';
import type { ThreadItem } from './types';

// Only inspect visible conversation content, never tool results, hidden reasoning or raw envelopes.
export function loadedMessageMatches(items: ThreadItem[], needle: string) {
  return items.flatMap(item => {
    if (!item.turnId) return [];
    let text: string;
    if (item.type === 'userMessage') {
      const prompt = item.content.filter(part => part.type === 'text')
        .map(part => userMessageText(part.text ?? '')).join('\n\n');
      text = parseHeartbeatPrompt(prompt)?.instructions ?? prompt;
    } else if (item.type === 'agentMessage' && item.phase !== 'commentary' && item.phase !== 'partial_answer') {
      text = heartbeatResponseText(item.text);
    } else return [];
    const at = text.toLowerCase().indexOf(needle);
    if (at < 0) return [];
    const start = Math.max(0, at - 12);
    const excerpt = (start ? '…' : '') + text.slice(start, at + needle.length + 180);
    const reply = item.type === 'agentMessage';
    return [{ entry: { turnId: item.turnId, itemId: item.id, key: itemKey(item),
      prompt: reply ? '回答' : excerpt, reply: reply ? excerpt : '' }, index: -1 }];
  });
}
