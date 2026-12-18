// A successful steer must never be repeated just because deletion failed.
// Store only identifiers, scoped to this tab. A complete native read retires stale markers.
const storageKey = 'codex-remote:steered-queue:v1';
const cleanup = new Map<string, Set<string>>();
try {
  const entries: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? '[]');
  if (Array.isArray(entries)) for (const entry of entries) {
    if (Array.isArray(entry) && typeof entry[0] === 'string' && Array.isArray(entry[1]) &&
        entry[1].every(id => typeof id === 'string')) cleanup.set(entry[0], new Set(entry[1]));
  }
} catch { /* Tab storage is optional. */ }

export function queueCleanup(threadId: string) {
  return cleanup.get(threadId) ?? new Set<string>();
}

export function saveQueueCleanup(threadId: string, ids: Set<string>) {
  if (ids.size) cleanup.set(threadId, ids);
  else cleanup.delete(threadId);
  try {
    if (cleanup.size) sessionStorage.setItem(storageKey, JSON.stringify([...cleanup].map(([key, set]) => [key, [...set]])));
    else sessionStorage.removeItem(storageKey);
  } catch { /* Keep the in-memory guard. */ }
}

// A dock can be remounted while the original steer/delete pair is in flight.
const running = new Map<string, { id: string }>();
const observers = new Map<string, Set<(id: string | null, refresh: boolean) => void>>();

export function observeQueueActions(threadId: string, listener: (id: string | null, refresh: boolean) => void) {
  const current = observers.get(threadId) ?? new Set();
  observers.set(threadId, current);
  current.add(listener);
  listener(running.get(threadId)?.id ?? null, false);
  return () => {
    current.delete(listener);
    if (!current.size) observers.delete(threadId);
  };
}

export function beginQueueAction(threadId: string, id: string) {
  if (running.has(threadId)) return null;
  const action = { id };
  running.set(threadId, action);
  const current = () => running.get(threadId) === action;
  observers.get(threadId)?.forEach(listener => listener(id, false));
  return {
    current,
    finish(refresh: boolean) {
      if (!current()) return;
      running.delete(threadId);
      observers.get(threadId)?.forEach(listener => listener(null, refresh));
    }
  };
}

export function clearQueueCleanup() {
  running.clear();
  cleanup.clear();
  try { sessionStorage.removeItem(storageKey); } catch { /* Optional storage. */ }
}
