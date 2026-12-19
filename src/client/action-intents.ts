import { v4 as randomUUID, v5 as fingerprint } from 'uuid';
import { clearQueueCleanup } from './queue-cleanup';
import { needsActionIdentity } from '../shared/action-policy';

const key = 'codex-remote:pending-actions:v2';
const namespace = '94ac91ad-266e-4716-92f7-41dfbcc4fc5a';
interface Intent { id: string; method: string; threadId?: string; startedAt: number; uncertain?: boolean }
const pending = new Map<string, Intent>();
const listeners = new Set<() => void>();
let unresolved: Intent[] = [];
export const uncertainMessage = '操作结果尚未确认，可能已经执行。请先核对 Desktop 中的记录；重新连接不会重发此操作。';

export function subscribeIntents(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function unconfirmedActions() {
  load();
  return unresolved;
}

function notify() {
  unresolved = [...pending.values()].filter(entry => entry.uncertain);
  listeners.forEach(listener => listener());
}

export function releaseCheckedAction(id: string) {
  load();
  for (const [hash, entry] of pending) {
    if (entry.id === id && entry.uncertain) {
      pending.delete(hash);
      persist();
      return;
    }
  }
}

export function isPendingAction(id: string) {
  load();
  return [...pending.values()].some(entry => entry.id === id);
}
let loaded = false;
function stableParams(params: unknown) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return params;
  const { clientUserMessageId: _id, ...rest } = params as Record<string, unknown>;
  return rest;
}

function persist() {
  notify();
  try { sessionStorage.setItem(key, JSON.stringify([...pending])); } catch { /* In-memory safety remains active. */ }
}

function load() {
  if (!loaded) {
    loaded = true;
    try {
      const entries: unknown = JSON.parse(sessionStorage.getItem(key) ?? '[]');
      if (Array.isArray(entries)) for (const entry of entries.slice(-200)) {
        if (Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' &&
            /^[a-f0-9-]{36}$/.test(entry[0]) && entry[1] && typeof entry[1] === 'object' &&
            typeof entry[1].id === 'string' && /^[a-f0-9-]{36}$/.test(entry[1].id) &&
            typeof entry[1].method === 'string' && needsActionIdentity(entry[1].method)) {
          const { id, method, threadId, startedAt } = entry[1];
          // A page reload also severs acknowledgement for requests still in flight.
          pending.set(entry[0], { id, method, uncertain: true, startedAt: Number.isFinite(startedAt) ? startedAt : 0,
            ...(typeof threadId === 'string' && threadId.length <= 512 ? { threadId } : {}) });
        }
      }
    } catch { /* A damaged browser record never triggers a write. */ }
    unresolved = [...pending.values()];
  }
}

export function actionIntent(method: string, params: unknown) {
  if (!needsActionIdentity(method)) return null;
  load();
  const inputAction = /^(?:turn\/(?:start|steer)|thread\/queue\/add)$/.test(method);
  const body = stableParams(params) as Record<string, unknown> | null;
  const hash = fingerprint(JSON.stringify(inputAction ? ['user-input', { threadId: body?.threadId, input: body?.input }] :
    [method, body]), namespace);
  const previous = pending.get(hash);
  if (previous && previous.method !== method) throw new Error(
    '同一条输入的上次操作结果尚未确认，可能已经执行。请先核对 Desktop 记录，不能改用排队或引导绕过确认。');
  const id = previous?.id ?? randomUUID();
  if (!pending.has(hash) && pending.size >= 200) throw new Error('待核对的操作过多，请先检查现有会话记录。');
  const entry = previous ?? { id, method, startedAt: Date.now(),
    ...(typeof body?.threadId === 'string' ? { threadId: body.threadId } : {}) };
  pending.set(hash, entry);
  persist();
  function markUncertain() {
    if (pending.get(hash)?.id !== id) return;
    pending.set(hash, { ...entry, uncertain: true });
    persist();
  }
  return { id, markUncertain, complete: () => { if (pending.get(hash)?.id === id) { pending.delete(hash); persist(); } } };
}

export function clearActionIntents() {
  pending.clear();
  clearQueueCleanup();
  notify();
  loaded = true;
  try {
    sessionStorage.removeItem(key);
    sessionStorage.removeItem('codex-remote:side-input-actions:v1');
  } catch { /* Storage can be disabled. */ }
}
