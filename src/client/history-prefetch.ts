import type { TurnTiming } from '../shared/turn-timing';
import type { ThreadHistoryPage } from './types';
export { isReadableHistoryItem } from '../shared/history-context';

/** One speculative page, shared with the foreground reader and never persisted. */
export class HistoryPrefetch {
  private entry: { key: string; controller: AbortController; promise: Promise<ThreadHistoryPage> } | null = null;

  read(key: string, load: (signal: AbortSignal) => Promise<ThreadHistoryPage>): Promise<ThreadHistoryPage> {
    if (this.entry?.key === key) return this.entry.promise;
    this.clear();
    const controller = new AbortController();
    const promise = load(controller.signal).then(page => {
      controller.signal.throwIfAborted();
      return page;
    }).catch(error => {
      if (this.entry?.controller === controller) this.entry = null;
      throw error;
    });
    this.entry = { key, controller, promise };
    return promise;
  }

  clear(): void {
    this.entry?.controller.abort();
    this.entry = null;
  }
}

export type EarlierResponse = ThreadHistoryPage & { successors?: ThreadHistoryPage[] };
type PageLoader = (cursor: string, signal: AbortSignal, lookahead: number) => Promise<EarlierResponse>;
const pageKey = (selection: number, thread: string, cursor: string) => JSON.stringify([selection, thread, cursor]);

/** A single queue owns speculative, pending and foreground reads until commit. */
export class EarlierPageChain {
  private entries = new Map<string, { controller: AbortController; promise: Promise<ThreadHistoryPage> }>();
  private generation = 0;

  prepare(key: string, load: (signal: AbortSignal) => Promise<ThreadHistoryPage>): Promise<ThreadHistoryPage> {
    const existing = this.entries.get(key);
    if (existing) return existing.promise;
    const controller = new AbortController();
    const entry = { controller, promise: load(controller.signal).then(page => {
      controller.signal.throwIfAborted();
      return page;
    }) };
    this.entries.set(key, entry);
    entry.promise.catch(() => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
    });
    return entry.promise;
  }

  read(selection: number, thread: string, cursor: string, load: PageLoader, depth = 1) {
    const key = pageKey(selection, thread, cursor);
    return this.prepare(key, async signal => {
      const { successors, ...first } = await load(cursor, signal, depth - 1);
      signal.throwIfAborted();
      if (first.nextCursor === cursor) throw new Error('未能继续读取更早的记录，请重新上滑重试。');
      let next = first.nextCursor;
      const seen = new Set([cursor]);
      for (const page of successors?.slice(0, depth - 1) ?? []) {
        if (!next || seen.has(next) || this.entries.size >= 3 || page.continuationError ||
            page.nextCursor === next || (page.nextCursor && seen.has(page.nextCursor))) break;
        seen.add(next);
        this.prepare(pageKey(selection, thread, next), async () => page);
        next = page.nextCursor;
      }
      return first;
    });
  }

  async warm(selection: number, thread: string, start: string, up: boolean, load: PageLoader) {
    const epoch = this.generation;
    const seen = new Set<string>();
    let cursor: string | null = start;
    for (let remaining = up ? 3 : 1; remaining && cursor && epoch === this.generation; remaining--) {
      if (seen.has(cursor)) return;
      seen.add(cursor);
      if (this.entries.size >= 3 && !this.entries.has(pageKey(selection, thread, cursor))) return;
      const page: ThreadHistoryPage = await this.read(selection, thread, cursor, load, remaining);
      cursor = page.nextCursor;
    }
  }

  commit(selection: number, thread: string, cursor: string) {
    this.take(pageKey(selection, thread, cursor));
  }

  take(key: string): Promise<ThreadHistoryPage> | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    this.entries.delete(key);
    return entry.promise;
  }

  clear(): void {
    this.generation++;
    for (const entry of this.entries.values()) entry.controller.abort();
    this.entries.clear();
  }
}

/** Side effects a compaction invalidation must have beyond prepared pages. */
export interface CompactionInvalidationEffects {
  /**
   * Advance the history revision. Clearing the chain cannot abort a page
   * that take() already handed to the foreground, so a taken-but-uncommitted
   * page is stopped only by making its captured revision stale: the commit
   * path rechecks the revision and must reject it after compaction.
   */
  advanceHistoryRevision?: () => void;
  /** Drop the thread's offline device snapshot, which holds pre-compaction history. */
  removeDeviceSnapshot?: (threadId: string) => void;
}

/**
 * Compaction rewrites a thread's completed history, so every page prepared
 * or cached from the pre-compaction chain is stale: abort the speculative
 * page and the whole successor chain, drop the thread's cached latest
 * page, advance the history revision so a page already taken by the
 * foreground cannot commit, and drop the offline device snapshot.
 * Without this, the post-compaction refresh could still serve pages
 * keyed by cursors that compaction replaced.
 */
export function invalidateAfterCompaction(threadId: string, prepared: {
  prefetch?: HistoryPrefetch;
  chain?: EarlierPageChain;
  historyCache: Map<string, ThreadHistoryPage>;
}, effects: CompactionInvalidationEffects = {}): void {
  prepared.prefetch?.clear();
  prepared.chain?.clear();
  prepared.historyCache.delete(threadId);
  effects.advanceHistoryRevision?.();
  effects.removeDeviceSnapshot?.(threadId);
}

/** Direction a speculative earlier-history prefetch is preparing for. */
export type PrefetchDirection = 'earlier' | 'settled';

/**
 * Dedup key for one speculative prefetch attempt. The direction is part of
 * the key: an underfilled/settled first prefetch (one page) must not dedup
 * away the deeper prefetch (three pages) that upward travel intent asks
 * for over the same head item.
 */
export function prefetchAttemptKey(threadId: string, headKey: string, itemCount: number,
  direction: PrefetchDirection): string {
  return JSON.stringify([threadId, headKey, itemCount, direction]);
}

export async function prepareHistoryPage(
  readPage: () => Promise<ThreadHistoryPage>,
  readTurns: (cursor: string) => Promise<{ data: TurnTiming[]; nextCursor: string | null }>,
  knownTurns: Record<string, TurnTiming>,
  turnsCursor: string | null,
  signal: AbortSignal
): Promise<ThreadHistoryPage> {
  const page = await readPage();
  signal.throwIfAborted();
  const turns = [...page.turns];
  const known = new Set([...Object.keys(knownTurns), ...turns.map(turn => turn.id)]);
  const missing = new Set(page.items.map(entry => entry.turnId).filter(id => !known.has(id)));
  const visited = new Set<string>();
  while (missing.size && turnsCursor !== null) {
    if (visited.has(turnsCursor) || visited.size >= 50) break;
    visited.add(turnsCursor);
    const result = await readTurns(turnsCursor);
    signal.throwIfAborted();
    turns.push(...result.data);
    result.data.forEach(turn => missing.delete(turn.id));
    const previous = turnsCursor;
    turnsCursor = result.nextCursor;
    if (turnsCursor === previous) break;
  }
  return { ...page, turns, turnsCursor };
}
