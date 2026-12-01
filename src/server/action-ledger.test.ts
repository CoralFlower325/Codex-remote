import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { ActionLedger } from './action-ledger.js';

const directories: string[] = [];
afterEach(async () => { for (const directory of directories.splice(0)) await fs.rm(directory, { recursive: true, force: true }); });
async function fixture() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'remote-actions-'));
  directories.push(directory);
  return { directory, ledger: new ActionLedger(directory), id: crypto.randomUUID() };
}
describe('durable native action confirmation', () => {
  it('persists uncertainty before dispatch and refuses native execution when storage is unavailable', async () => {
    const { directory, ledger, id } = await fixture();
    const dispatch = vi.fn(async () => {
      const persisted = JSON.parse(await fs.readFile(path.join(directory, `${id}.json`), 'utf8'));
      expect(persisted.state).toBe('pending');
      expect(typeof persisted.fingerprint).toBe('string');
      return { ok: true };
    });
    await ledger.execute(id, 'turn/start', {}, dispatch);
    const blocked = path.join(directory, 'blocked');
    await fs.writeFile(blocked, 'not a directory');
    const unavailable = vi.fn(async () => ({ ok: true }));
    await expect(new ActionLedger(blocked).execute(crypto.randomUUID(), 'turn/start', {}, unavailable))
      .rejects.toThrow();
    expect(unavailable).not.toHaveBeenCalled();
  });

  it('returns the confirmed result after a process restart without resubmitting', async () => {
    const { directory, ledger, id } = await fixture();
    const dispatch = vi.fn(async () => ({ turn: { id: 'turn-a' } }));
    await ledger.execute(id, 'turn/start', { threadId: 'a' }, dispatch);
    expect(await new ActionLedger(directory).execute(id, 'turn/start', { threadId: 'a' }, dispatch))
      .toEqual({ turn: { id: 'turn-a' } });
    expect(dispatch).toHaveBeenCalledTimes(1);
    await expect(ledger.execute(id, 'turn/start', { threadId: 'b' }, dispatch)).rejects.toThrow('另一项');
  });
  it('does not replay an action with a lost native acknowledgement', async () => {
    const { directory, ledger, id } = await fixture();
    const dispatch = vi.fn(async () => { throw new Error('socket closed'); });
    await expect(ledger.execute(id, 'turn/start', {}, dispatch)).rejects.toThrow('阻止');
    await expect(new ActionLedger(directory).execute(id, 'turn/start', {}, dispatch)).rejects.toThrow('阻止');
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
  it('honors legacy receipts, pending and corrupt markers without dispatch or enumerating a large directory', async () => {
    const { ledger, directory } = await fixture();
    const method = 'turn/start', params = { threadId: 'old' };
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify([method, params])).digest('hex');
    const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()] as const;
    await fs.writeFile(path.join(directory, ids[0] + '.json'), JSON.stringify({ state: 'done', result: { ok: true }, fingerprint }));
    await fs.writeFile(path.join(directory, ids[1] + '.json'), JSON.stringify({ state: 'pending', fingerprint }));
    await fs.writeFile(path.join(directory, ids[2] + '.json'), '{');
    const dispatch = vi.fn(async () => ({ ok: true }));
    const scan = vi.spyOn(fs, 'readdir').mockRejectedValue(new Error('Unexpected full directory scan'));
    try {
      expect(await ledger.execute(ids[0], method, params, dispatch)).toEqual({ ok: true });
      for (const id of ids.slice(1)) await expect(ledger.execute(id, method, params, dispatch)).rejects.toThrow('阻止');
      expect(dispatch).not.toHaveBeenCalled();
      const fresh = crypto.randomUUID();
      await ledger.execute(fresh, method, params, dispatch);
      const backward = JSON.parse(await fs.readFile(path.join(directory, fresh + '.json'), 'utf8'));
      expect(backward).toMatchObject({ state: 'done', result: { ok: true }, fingerprint });
      expect(scan).not.toHaveBeenCalled();
    } finally { scan.mockRestore(); }
  });
  it('retains a confirmed identity for a large native result across restarts and downgrade markers', async () => {
    const { ledger, directory, id } = await fixture();
    const result = { turn: { id: 'native-turn', status: 'inProgress', items: ['x'.repeat(5 * 1024 * 1024)] } };
    const dispatch = vi.fn(async () => result);
    const expected = { turn: { id: 'native-turn', status: 'inProgress' } };
    expect(await ledger.execute(id, 'turn/start', {}, dispatch)).toBe(result);
    expect(JSON.parse(await fs.readFile(path.join(directory, id + '.json'), 'utf8'))).toMatchObject({state:'done',result:expected});
    expect(await new ActionLedger(directory).execute(id, 'turn/start', {}, dispatch)).toEqual(expected);
    await fs.unlink(path.join(directory, id + '.json')); // Simulate a missing compatibility marker.
    expect(await new ActionLedger(directory).execute(id, 'turn/start', {}, dispatch)).toEqual(expected);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
  it('preserves the whole original result and v0.3.2 replay between 1 and 4 MiB', async () => {
    const { ledger, directory, id } = await fixture();
    const result = { turn: { id:'native-turn', items:['x'.repeat(3 * 1024 * 1024)] } };
    const dispatch = vi.fn(async () => result);
    expect(await ledger.execute(id, 'turn/start', {}, dispatch)).toBe(result);
    expect(await new ActionLedger(directory).execute(id, 'turn/start', {}, dispatch)).toEqual(result);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
  it('fails closed when SQLite is unreadable without invalidating intact legacy confirmations', async () => {
    const { ledger,directory,id } = await fixture(); const dispatch=vi.fn(async()=>({ ok:true }));
    await ledger.execute(id, 'turn/start', {}, dispatch);
    await fs.writeFile(path.join(directory, 'receipts.sqlite'), 'corrupt index');
    await expect(ledger.execute(crypto.randomUUID(), 'turn/start', {}, dispatch)).rejects.toThrow();
    expect(await ledger.execute(id, 'turn/start', {}, dispatch)).toEqual({ok:true});
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
  it('returns the original native confirmation if the index fails after dispatch but the durable legacy marker succeeds', async () => {
    const { directory, ledger, id } = await fixture();
    const result = { turn: { id: 'confirmed' } };
    const send = vi.fn(async () => {
      await fs.writeFile(path.join(directory, 'receipts.sqlite'), 'index became unavailable');
      return result;
    });
    expect(await ledger.execute(id, 'turn/start', {}, send)).toBe(result);
    expect(await new ActionLedger(directory).execute(id, 'turn/start', {}, send)).toEqual(result);
    expect(send).toHaveBeenCalledOnce();
  });

  it('keeps an index confirmation when the legacy marker replacement fails after dispatch', async () => {
    const { directory, ledger, id } = await fixture();
    const result = { turn: { id: 'confirmed' } };
    const rename = vi.spyOn(fs, 'rename').mockRejectedValueOnce(Error('write unavailable'));
    const send = vi.fn(async () => result);
    try {
      expect(await ledger.execute(id, 'turn/start', {}, send)).toBe(result);
      expect(await new ActionLedger(directory).execute(id, 'turn/start', {}, send)).toEqual(result);
      expect(JSON.parse(await fs.readFile(path.join(directory,id+'.json'),'utf8')).state).toBe('pending');
      expect(send).toHaveBeenCalledOnce();
    } finally { rename.mockRestore(); }
  });
  it('coalesces concurrent dispatch attempts or blocks a race before native execution', async () => {
    const { ledger, id } = await fixture();
    const dispatch = vi.fn(async () => { await new Promise(resolve => setTimeout(resolve, 10)); return { ok: true }; });
    const results = await Promise.allSettled([ledger.execute(id, 'turn/start', {}, dispatch),
      ledger.execute(id, 'turn/start', {}, dispatch)]);
    expect(results.some(result => result.status === 'fulfilled')).toBe(true);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});
