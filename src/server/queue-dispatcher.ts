import type { ClientRpcMethod } from '../shared/protocol.js';

import type { QueueCoordination } from './queue-coordination.js';
import { NativeRpcError } from '../shared/native-error.js';

type Rpc = <T>(method: ClientRpcMethod, params: unknown) => Promise<T>;

export class QueueDispatcher {
  private threads = new Set<string>();
  private running = new Map<string, Promise<void>>();
  private pending = new Set<string>();
  private restoring: Promise<void> | null = null;
  private initiallyRestored = false;
  private awaitingLiveEvent = new Set<string>();
  private volatileClaims = new Set<string>();
  constructor(private rpc: Rpc,
    private report: (threadId: string, message: string) => void = () => {
      console.warn('[queue] 派发未确认，保留原生队列，等待恢复后重新核对。');
    }, private store?: QueueCoordination, private changed?: (threadId: string) => void) {}

  async recover(): Promise<void> {
    if (this.store && !this.initiallyRestored) {
      if (!this.restoring) this.restoring = this.restore().then(() => { this.initiallyRestored = true; })
        .finally(() => { this.restoring = null; });
      await this.restoring;
      return;
    }
    // One native read at a time; do not saturate Desktop during recovery.
    for (const id of this.threads) {
      if (!this.awaitingLiveEvent.has(id)) await this.drain(id);
    }
  }

  private async restore() {
    // Cold start only observes native queues. Dispatch needs a subsequent live
    // completion/new submission or an explicit human action.
    let after = '';
    while (true) {
      const page = this.store!.watched(after);
      if (!page.length) return;
      for (const threadId of page) {
        after = threadId;
        if (!this.threads.has(threadId)) this.awaitingLiveEvent.add(threadId);
        try {
          const head = await this.rpc<{ data: unknown[] }>('thread/queue/list', { threadId, limit: 1 });
          if (head.data.length) this.threads.add(threadId);
          else if (!this.threads.has(threadId)) {
            this.awaitingLiveEvent.delete(threadId);
            this.store!.forget(threadId);
          }
        } catch { this.threads.add(threadId); this.report(threadId, '待发队列尚未核对。'); }
      }
    }
  }

  rememberInput(threadId: string, clientId: string) { this.store?.rememberInput(threadId, clientId); }
  legacyQueuedInput(threadId: string, clientId: string) { return this.store?.ownsInput(threadId, clientId) ?? false; }

  private claim(threadId: string, id: string): boolean {
    if (this.store) return this.store.claim(threadId, id);
    const key = JSON.stringify([threadId, id]);
    if (this.volatileClaims.has(key)) return false;
    this.volatileClaims.add(key);
    return true;
  }

  private async submitClaimed<T>(thread: string, id: string, submit: () => Promise<T>) {
    try { return await submit(); }
    catch (error) {
      // These protocol errors reject the request before execution. Timeouts,
      // transport failures and generic native failures keep the durable hold.
      if (error instanceof NativeRpcError && [-32600, -32601, -32602].includes(error.code ?? 0)) {
        this.store?.releaseRejected(thread, id);
        this.volatileClaims.delete(JSON.stringify([thread, id]));
        this.changed?.(thread);
      }
      throw error;
    }
  }

  async start(threadId: string, id: string) {
    if (!this.claim(threadId, id)) throw new NativeRpcError({ code: -32092,
      message: '这条待发消息已提交或正在核对，Remote 不会再次发送。请在 Desktop 核对。' });
    this.changed?.(threadId);
    return this.submitClaimed(threadId, id, () => this.rpc('thread/queue/start', { threadId, queuedSubmissionId: id }));
  }

  alreadyCleaned(threadId: string, id: string) { return this.store?.cleaned(threadId, id) ?? false; }

  async guide(threadId: string, id: string | null, expectedTurnId: string, expectedClientId: string, expectedInput?: unknown[]) {
    // Read authoritative input, including skill/image parts. Cursors are
    // bounded and never guessed; an absent/changed row must not cause a steer.
    let cursor: string | null = null;
    const seen = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const page: { data: Array<{ id: string; clientUserMessageId: string; input: unknown[] }>; nextCursor?: string | null }
        = await this.rpc('thread/queue/list', { threadId, limit: 100, ...(cursor ? { cursor } : {}) });
      const row = page.data.find(item => id === null ? item.clientUserMessageId === expectedClientId : item.id === id);
      if (row && typeof row.id === 'string' && row.clientUserMessageId === expectedClientId && Array.isArray(row.input) &&
          (!expectedInput || JSON.stringify(expectedInput) === JSON.stringify(row.input))) {
        if (!this.claim(threadId, row.id)) throw new NativeRpcError({ code: -32092,
          message: '待发消息已有提交记录，请先在 Desktop 核对，不能重新引导。' });
        this.changed?.(threadId);
        await this.submitClaimed(threadId, row.id, () => this.rpc('turn/steer', {
          threadId, expectedTurnId, input: row.input, clientUserMessageId: row.clientUserMessageId
        }));
        const result = await this.rpc<{ deleted: boolean }>('thread/queue/delete', { threadId, queuedSubmissionId: row.id }).catch(() => null);
        if (result?.deleted) this.store?.markCleaned(threadId, row.id);
        this.changed?.(threadId);
        return { cleanup: result?.deleted ? 'confirmed' : 'unconfirmed' };
      }
      cursor = page.nextCursor ?? null;
      if (!cursor || seen.has(cursor)) break;
      seen.add(cursor);
    }
    throw new NativeRpcError({ code: -32093, message: '原生待发消息已改变或不可用，未发送引导。' });
  }

  async track(threadId: string) {
    this.store?.watch(threadId);
    this.threads.add(threadId);
    return this.drain(threadId);
  }

  drain(threadId: string): Promise<void> {
    this.awaitingLiveEvent.delete(threadId);
    if (!this.threads.has(threadId)) return Promise.resolve();
    const existing = this.running.get(threadId);
    if (existing) { this.pending.add(threadId); return existing; }
    const request = (async () => {
      const { data } = await this.rpc<{ data: Array<{ id: string; clientUserMessageId?: string }> }>('thread/queue/list', { threadId, limit: 1 });
      if (!data[0]) { this.threads.delete(threadId); this.store?.forget(threadId); return; }
      // A native/Desktop-owned or pre-upgrade queue may not have a Remote
      // claim. Never auto-send a row whose original ownership we cannot prove.
      if (this.store && (!data[0].clientUserMessageId || !this.store.ownsInput(threadId, data[0].clientUserMessageId))) return;
      const { thread } = await this.rpc<{ thread: { status: { type: string } } }>('thread/read', { threadId, includeTurns: false });
      if (thread.status.type === 'active') return;
      // The native queue consumes the selected id atomically, including Desktop dispatch.
      if (this.store?.held(threadId, data[0].id) || this.volatileClaims.has(JSON.stringify([threadId, data[0].id]))) return;
      await this.start(threadId, data[0].id);
    })().catch(() => {
      this.report(threadId, '待发消息派发未确认，消息仍由原生队列管理。连接恢复后会先核对队列；也可检查会话后手动发送。');
    }).finally(() => {
      this.running.delete(threadId);
      if (this.pending.delete(threadId)) void this.drain(threadId);
    });
    this.running.set(threadId, request);
    return request;
  }
}
