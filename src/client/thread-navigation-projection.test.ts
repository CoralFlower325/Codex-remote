import { describe, expect, it } from 'vitest';
import { LoadedOutlineProjection, loadedOutline, mergeOutlineTurns, navigationLocations } from './thread-navigation';
import { upsertItem } from './remote-state';
import { maySaveLatestDeviceWindow } from './latest-device-window';
import type { ThreadItem } from './types';
import type { OutlineTurn } from '../shared/thread-outline';
import type { TurnTiming } from '../shared/turn-timing';

const user = (turnId: string, id = turnId, text = id): ThreadItem =>
  ({ turnId, id, type: 'userMessage', content: [{ type: 'text', text }] });
const answer = (turnId: string, id = turnId + '-a', text = id): ThreadItem =>
  ({ turnId, id, type: 'agentMessage', text, phase: 'final_answer' });
const timing = (id: string, startedAt: number): TurnTiming =>
  ({ id, status: 'completed', startedAt, completedAt: startedAt + 5, durationMs: 5000 });

// Independent pre-optimization reducer. A partial window can start midway through a turn.
function reference(current: OutlineTurn[], incoming: OutlineTurn[], native = false) {
  const byId = new Map(current.map(turn => [turn.id, turn]));
  for (const turn of incoming) {
    const old = byId.get(turn.id), messages = [...(old?.messages ?? [])];
    for (const message of turn.messages) {
      const i = messages.findIndex(entry => entry.itemId === message.itemId);
      if (i < 0) messages.push(message);
      else messages[i] = { ...message, reply: message.reply || messages[i]!.reply };
    }
    const i = native ? messages.findIndex(entry => entry.itemId === turn.messages[0]?.itemId) : -1;
    if (i > 0) messages.unshift(...messages.splice(i, 1));
    byId.set(turn.id, { ...turn, ...(turn.startedAt == null ? old : {}), messages });
  }
  return [...byId.values()].sort((a,b) => (a.startedAt ?? Infinity) - (b.startedAt ?? Infinity));
}

describe('incremental outline matches full projection', () => {
  it('preserves current native order, steering questions, replacements, bounded paging and timing changes', () => {
    const p = new LoadedOutlineProjection();
    let state: OutlineTurn[] = [], expected: OutlineTurn[] = [];
    let timings: Record<string, TurnTiming> = {};
    const step = (items: ThreadItem[]) => {
      expected = reference(expected, loadedOutline(items, timings));
      const patches = p.update(items, timings);
      state = mergeOutlineTurns(state, patches);
      expect(state).toEqual(expected);
      expect(navigationLocations(state).rows.map(x => x.key)).toEqual(expected.flatMap(turn =>
        turn.messages.map(message => JSON.stringify([turn.id, message.itemId]))));
      return patches;
    };
    let items = [user('a'), answer('a'), user('a','steer'), answer('a','later'), user('b'), answer('b')];
    step(items);
    const a = state[0], positions = navigationLocations(state);
    items = upsertItem(items, answer('b', 'b-a', ' changed'), true);
    expect(step(items).map(x => x.id)).toEqual(['b']);
    expect(state[0]).toBe(a);
    expect(navigationLocations(state)).toBe(positions);
    const older = [user('z'), answer('z')];
    items = [...older, ...items];
    expect(step(items).map(x => x.id)).toEqual(['z']);
    timings = { z: timing('z', 1), a: timing('a', 2), b: timing('b', 3) };
    step(items);
    items = items.slice(4); step(items);
    const native = [{ ...timing('a', 2), messages: [{ itemId: 'a', prompt: 'a', reply: 'Earlier native answer' }] }];
    expected = reference(reference(expected, native, true), loadedOutline(items, timings));
    state = mergeOutlineTurns(mergeOutlineTurns(state, native, true), p.overlay(native));
    expect(state).toEqual(expected);
    items = [user('a','steer','corrected steering'), {...answer('a','later'), type:'agentMessage',
      text:'hidden', phase:'commentary'}, user('b'), answer('b')];
    step(items);
    items = [items[0]!, answer('a','later','edited final'), items[2]!, items[3]!]; step(items);
    items = [user('b'), answer('b'), user('a'), answer('a')]; step(items);
    step([]); step(older);
  });

  it('changes a single excerpt in a giant turn and skips a non-final answer or unchanged clipped reply', () => {
    const p = new LoadedOutlineProjection();
    const timings = {};
    let items = Array.from({length: 2500}, (_, i) => [user('t','q'+i),answer('t','a'+i)]).flat();
    const initial = mergeOutlineTurns([], p.update(items,timings));
    items = upsertItem(items,answer('t','a2499','x'.repeat(400)));
    const changed = p.update(items,timings);
    expect(changed).toHaveLength(1);
    expect(changed[0]!.messages).toHaveLength(1);
    const merged = mergeOutlineTurns(initial,changed);
    expect(merged).toEqual(reference(initial, loadedOutline(items,timings)));
    expect(merged[0]!.messages[0]).toBe(initial[0]!.messages[0]);
    items = upsertItem(items,answer('t','a2499','more'),true);
    expect(p.update(items,timings)).toEqual([]);
    const end = [...items,answer('t','replacement')]; p.update(end,timings);
    expect(p.update(upsertItem(end,answer('t','a2499','obsolete')),timings)).toEqual([]);
  });
});

describe('device snapshot write eligibility', () => {
  const latest = { selection: 1, active:'a', verified:'a', timed:'a',
    viewingHistory:false, newerCursor:null, provisional:null };
  it('allows the verified latest window only; rechecks selection even after returning to the same thread', () => {
    expect(maySaveLatestDeviceWindow('a',1, latest)).toBe(true);
    for (const change of [{ timed:null }, {verified:null}, {active:'b'}, {viewingHistory:true},
      {newerCursor:'more'}, {provisional:'loading' as const}, {provisional:'failed' as const}, {selection:3}]) {
      expect(maySaveLatestDeviceWindow('a',1,{...latest,...change})).toBe(false);
    }
  });
});
