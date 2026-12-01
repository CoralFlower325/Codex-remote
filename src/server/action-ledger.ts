import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { withReceiptIndex } from './receipt-index.js';

interface RecordEntry { fingerprint: string; state: 'pending' | 'done' | 'failed'; result?: unknown;
  error?: { message: string; code?: number }; }
const uncertain = '操作可能已经执行，但未收到确认。为避免重复执行，已阻止自动重发；请先在 Desktop 核对会话记录。';

async function syncDirectory(directory: string): Promise<void> {
  // Windows does not expose directory fsync through Node's file handles.
  if (process.platform === 'win32') return;
  const handle = await fs.open(directory, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}

// Compact only result fields whose bodies can be fetched independently. The
// first caller receives the native result; replay never dispatches to recover it.
function storeResult(fingerprint: string, method: string, result: unknown): RecordEntry {
  const intact: RecordEntry = { fingerprint, state: 'done', result };
  // Preserve the original v0.3.2 replay contract; only project oversized results.
  if (Buffer.byteLength(JSON.stringify(intact)) <= 4 * 1024 * 1024) return intact;
  let receipt = result;
  if (result && typeof result === 'object') {
    const value = result as Record<string, unknown>;
    if (/^(turn\/start|review\/start)$/.test(method) && value.turn && typeof value.turn === 'object') {
      const { items: _items, ...turn } = value.turn as Record<string, unknown>;
      receipt = { ...value, turn };
    } else if (/^thread\/(start|fork|revert)$/.test(method) && value.thread && typeof value.thread === 'object') {
      const { turns: _turns, ...thread } = value.thread as Record<string, unknown>;
      receipt = { ...value, thread };
    }
  }
  const record: RecordEntry = { fingerprint, state: 'done', result: receipt };
  if (receipt !== result && Buffer.byteLength(JSON.stringify(record)) <= 4 * 1024 * 1024) return record;
  // A v0.3.2 rollback also understands this definitive receipt and will not
  // dispatch the write. Never invent missing fields to mimic a native result.
  return { fingerprint, state: 'failed', error: { code: -32091,
    message: 'Desktop 已确认执行，详细回执过大。请在 Desktop 核对最新结果，不要重复提交。' } };
}

export class ActionLedger {
  private running = new Map<string, Promise<unknown>>();
  constructor(private directory: string) {}

  async execute(id: string, method: string, params: unknown, dispatch: () => Promise<unknown>): Promise<unknown> {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error('操作标识无效。');
    const { clientUserMessageId: _messageId, ...body } =
      (params && typeof params === 'object' && !Array.isArray(params) ? params : {}) as Record<string, unknown>;
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify([method, body])).digest('hex');
    const file = path.join(this.directory, `${id}.json`);
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    let existing: RecordEntry | null = null;
    try { existing = JSON.parse(await fs.readFile(file, 'utf8')) as RecordEntry; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(uncertain); }
    if (!existing || existing.state === 'pending') {
      const indexed = withReceiptIndex(this.directory, db =>
        db.prepare('SELECT entry FROM receipts WHERE id = ?').get(id));
      if (indexed) {
        const entry = JSON.parse(String(indexed.entry)) as RecordEntry;
        if (existing && entry.fingerprint !== existing.fingerprint) throw new Error(uncertain);
        existing = entry;
      }
    }
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new Error('操作标识已用于另一项请求。');
      if (this.running.has(id)) return this.running.get(id)!;
      if (existing.state === 'done') return existing.result;
      if (existing.state === 'failed') throw Object.assign(new Error(existing.error?.message ?? uncertain), existing.error);
      throw new Error(uncertain);
    }
    // The direct v0.3.2 marker is also a downgrade guard. No directory scan,
    // global entry cap, bulk migration or deletion of an uncertain record.
    const handle = await fs.open(file, 'wx', 0o600).catch(async (error: NodeJS.ErrnoException) => {
      if (error.code === 'EEXIST') throw new Error(uncertain);
      throw error;
    });
    try { await handle.writeFile(JSON.stringify({ fingerprint, state: 'pending' })); await handle.sync(); }
    finally { await handle.close(); }
    await syncDirectory(path.dirname(this.directory));
    await syncDirectory(this.directory);
    withReceiptIndex(this.directory, db =>
      db.prepare('INSERT INTO receipts (id, entry) VALUES (?, ?)').run(id, JSON.stringify({ fingerprint, state: 'pending' })));
    const operation = (async () => {
      let final: RecordEntry;
      let original: unknown;
      let accepted = false;
      try {
        const result = await dispatch();
        original = result;
        accepted = true;
        final = storeResult(fingerprint, method, result);
      } catch (error) {
        const native = error as { code?: number; message?: string };
        if (!Number.isInteger(native.code)) throw new Error(uncertain, { cause: error });
        final = { fingerprint, state: 'failed', error: { code: native.code!, message: native.message ?? '操作失败。' } };
      }
      const bytes = JSON.stringify(final);
      // One durable confirmation is enough: the legacy file was already synced
      // as pending before dispatch. Even an older host cannot replay this write.
      let indexed = false;
      try {
        indexed = withReceiptIndex(this.directory, db =>
          Number(db.prepare('UPDATE receipts SET entry = ? WHERE id = ?').run(bytes, id).changes) === 1);
      } catch { /* An intact compatibility file can still confirm the result. */ }
      try {
        const temporary = `${file}.${crypto.randomUUID()}.tmp`;
        const output = await fs.open(temporary, 'wx', 0o600);
        try { await output.writeFile(bytes); await output.sync(); } finally { await output.close(); }
        await fs.rename(temporary, file);
        await syncDirectory(this.directory);
      } catch (cause) { if (!indexed) throw new Error(uncertain, { cause }); }
      if (!accepted && final.state === 'failed') throw Object.assign(new Error(final.error!.message), final.error);
      return original;
    })();
    this.running.set(id, operation);
    try { return await operation; } finally { this.running.delete(id); }
  }
}
