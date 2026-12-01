import type { OutlineMessage, OutlineTurn } from '../shared/thread-outline';
import { outlineMessages, outlineReply } from '../shared/thread-outline';
import type { TurnTiming } from '../shared/turn-timing';
import { replacementIndex } from './item-replacements';
import { itemKey } from './remote-state';
import type { ThreadItem } from './types';

const byId = new WeakMap<OutlineTurn[], Map<string, number>>();
type Location = { turn: number; message: number; key: string };
type Locations = { rows: Location[]; byKey: Map<string, number>; lastByTurn: Map<string, string> };
const locations = new WeakMap<OutlineTurn[], Locations>();
const messageIds = new WeakMap<OutlineMessage[], Map<string, number>>();

export function navigationLocations(turns: OutlineTurn[]): Locations {
  const previous = locations.get(turns);
  if (previous) return previous;
  const rows: Location[] = [], byKey = new Map<string, number>(), lastByTurn = new Map<string, string>();
  for (const [turn, entry] of turns.entries()) for (const [message, summary] of entry.messages.entries()) {
    const key = itemKey({ turnId: entry.id, id: summary.itemId });
    byKey.set(key, rows.length);
    lastByTurn.set(entry.id, key);
    rows.push({ turn, message, key });
  }
  const result = { rows, byKey, lastByTurn };
  locations.set(turns, result);
  return result;
}

function mergeMessages(existing: OutlineMessage[], incoming: OutlineMessage[], native: boolean) {
  let next = existing;
  const update = () => { if (next === existing) next = existing.slice(); };
  let indices = messageIds.get(existing);
  if (!indices) { indices = new Map(existing.map((message, index) => [message.itemId, index])); messageIds.set(existing, indices); }
  for (const message of incoming) {
    const i = indices.get(message.itemId);
    if (i === undefined) {
      update();
      if (indices === messageIds.get(existing)) indices = new Map(indices);
      indices.set(message.itemId, next.length); next.push(message); continue;
    }
    const prev = next[i]!, reply = message.reply || prev.reply;
    if (message.prompt !== prev.prompt || reply !== prev.reply) {
      update(); next[i] = reply === message.reply ? message : { ...message, reply };
    }
  }
  const first = native && incoming[0];
  const position = first ? indices.get(first.itemId)! : 0;
  if (position > 0) { update(); next.unshift(...next.splice(position, 1)); }
  else if (next !== existing) messageIds.set(next, indices);
  return next;
}

const time = (turn: OutlineTurn) => turn.startedAt ?? Infinity;
function sameTiming(a: TurnTiming, b: TurnTiming) {
  return a.status === b.status && a.startedAt === b.startedAt && a.completedAt === b.completedAt &&
    a.durationMs === b.durationMs && a.errorWillRetry === b.errorWillRetry &&
    (a.error === b.error || JSON.stringify(a.error) === JSON.stringify(b.error));
}

export function mergeOutlineTurns(current: OutlineTurn[], incoming: OutlineTurn[], nativeSummaries = false): OutlineTurn[] {
  if (!incoming.length) return current;
  let next = current, ids = byId.get(current);
  if (!ids) { ids = new Map(current.map((turn, i) => [turn.id, i])); byId.set(current, ids); }
  let reindex = false, layoutChanged = false;
  const update = () => { if (next === current) next = current.slice(); };
  for (const turn of incoming) {
    const index = ids.get(turn.id);
    if (index === undefined) {
      update();
      if (ids === byId.get(current)) ids = new Map(ids);
      ids.set(turn.id, next.length);
      if (next.length && time(next[next.length - 1]!) > time(turn)) reindex = true;
      next.push(turn); layoutChanged = true; continue;
    }
    const existing = next[index]!;
    const messages = mergeMessages(existing.messages, turn.messages, nativeSummaries);
    const timing = turn.startedAt == null ? existing : turn;
    if (messages === existing.messages && (timing === existing || sameTiming(timing, existing))) continue;
    update();
    if (time(timing) !== time(existing)) reindex = true;
    if (messages.length !== existing.messages.length || (nativeSummaries && messages[0]?.itemId !== existing.messages[0]?.itemId))
      layoutChanged = true;
    next[index] = { ...timing, messages };
  }
  if (next === current) return current;
  if (reindex) next.sort((a, b) => time(a) - time(b));
  else byId.set(next, ids);
  const previous = !reindex && !layoutChanged && locations.get(current);
  if (previous) locations.set(next, previous);
  return next;
}

type MessageItem = Extract<ThreadItem, { type: 'userMessage' | 'agentMessage' }>;
function isMessage(item: ThreadItem): item is MessageItem {
  return !!item.turnId && (item.type === 'userMessage' || item.type === 'agentMessage');
}
function projected(id: string, messages: OutlineMessage[], timings: Record<string, TurnTiming>): OutlineTurn {
  return { id, status: 'inProgress', startedAt: null, completedAt: null, durationMs: null, ...timings[id], messages };
}

// Full projection for a new window and the reference implementation for incremental equivalence.
export function loadedOutline(items: ThreadItem[], timings: Record<string, TurnTiming>): OutlineTurn[] {
  const groups = new Map<string, MessageItem[]>();
  for (const item of items) {
    if (!isMessage(item)) continue;
    const group = groups.get(item.turnId!) ?? [];
    group.push(item);
    groups.set(item.turnId!, group);
  }
  return [...groups].map(([id, group]) => projected(id, outlineMessages(group), timings));
}

type Group = { indices: number[]; messages: OutlineMessage[]; finalAnswer: Map<number, number> };
const isReply = (item: MessageItem) => item.type === 'agentMessage' && item.phase !== 'commentary' && item.phase !== 'partial_answer';
function rebuildGroup(group: Group, items: ThreadItem[]) {
  const input = group.indices.map(i => items[i] as MessageItem);
  group.messages = outlineMessages(input);
  group.finalAnswer.clear();
  let question = -1, last = -1;
  for (const [position, item] of input.entries()) {
    if (item.type === 'userMessage') { question++; last = -1; }
    else if (question >= 0 && isReply(item)) {
      if (last >= 0) group.finalAnswer.delete(last);
      last = group.indices[position]!;
      group.finalAnswer.set(last, question);
    }
  }
}

/** The comparison touches item references only. Never parse unchanged questions, replies or internal outputs. */
export class LoadedOutlineProjection {
  private previous: ThreadItem[] = [];
  private timings: Record<string, TurnTiming> = {};
  private groups = new Map<string, Group>();

  update(items: ThreadItem[], timings: Record<string, TurnTiming>) {
    const dirty = new Set<string>(), rebuild = new Set<string>(), copied = new Set<string>();
    const patches = new Map<string, OutlineMessage[]>();
    let reset = false;
    const previous = this.previous, shared = Math.min(previous.length, items.length);
    if (items.length < previous.length) reset = true;
    const replaced = replacementIndex(previous, items);
    if (!reset && previous !== items) for (let i = replaced ?? 0, end = replaced === undefined ? shared : replaced + 1; i < end; i++) {
      const a = previous[i]!, b = items[i]!;
      if (a === b) continue;
      if (!isMessage(a) && !isMessage(b)) continue;
      if (!isMessage(a) || !isMessage(b) || a.turnId !== b.turnId || a.type !== b.type || a.id !== b.id) { reset = true; break; }
      const id = b.turnId!;
      if (a.type === 'agentMessage' && b.type === 'agentMessage' && isReply(a) === isReply(b)) {
        const group = this.groups.get(id)!;
        const index = group.finalAnswer.get(i);
        if (index !== undefined && a.text !== b.text) {
          const reply = outlineReply(b.text);
          const message = group.messages[index]!;
          if (reply !== message.reply) {
            if (!copied.has(id)) { group.messages = group.messages.slice(); copied.add(id); }
            const changed = { ...message, reply };
            group.messages[index] = changed; dirty.add(id);
            const patch = patches.get(id) ?? [];
            patch.push(changed); patches.set(id, patch);
          }
        }
      } else { dirty.add(id); rebuild.add(id); }
    }
    if (reset) {
      // Paging can move every index. Reindex references once; keep the excerpts of unchanged turns.
      const previousGroups = this.groups;
      this.groups = new Map();
      dirty.clear(); patches.clear(); rebuild.clear();
      for (let i = 0; i < items.length; i++) {
        const item = items[i]!;
        if (!isMessage(item)) continue;
        const id = item.turnId!, group = this.groups.get(id) ?? { indices: [], messages: [], finalAnswer: new Map<number, number>() };
        group.indices.push(i); this.groups.set(id, group);
      }
      for (const [id, group] of this.groups) {
        const old = previousGroups.get(id);
        if (old && old.indices.length === group.indices.length &&
            group.indices.every((index, j) => items[index] === previous[old.indices[j]!])) {
          group.messages = old.messages;
          group.indices.forEach((index, j) => {
            const message = old.finalAnswer.get(old.indices[j]!);
            if (message !== undefined) group.finalAnswer.set(index, message);
          });
        } else { dirty.add(id); rebuild.add(id); }
      }
    }
    for (let i = reset ? items.length : shared; i < items.length; i++) {
      const item = items[i]!;
      if (!isMessage(item)) continue;
      const id = item.turnId!;
      const group = this.groups.get(id) ?? { indices: [], messages: [], finalAnswer: new Map<number, number>() };
      group.indices.push(i); this.groups.set(id, group); dirty.add(id); rebuild.add(id);
    }
    for (const id of rebuild) rebuildGroup(this.groups.get(id)!, items);
    if (this.timings !== timings) for (const id of this.groups.keys()) {
      if (timings[id] !== this.timings[id]) dirty.add(id);
    }
    this.previous = items; this.timings = timings;
    return [...dirty].map(id => projected(id, !rebuild.has(id) && patches.has(id) ? patches.get(id)! : this.groups.get(id)!.messages, timings));
  }

  // A native summary may arrive after a local reply. Reapply only the loaded turns on that page.
  overlay(ids: OutlineTurn[]) {
    return ids.flatMap(({id}) => {
      const group = this.groups.get(id);
      return group ? [projected(id, group.messages, this.timings)] : [];
    });
  }
}
