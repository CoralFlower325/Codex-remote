import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { QueueStore } from './queue-coordination.js';
import { NativeRpcError } from '../shared/native-error.js';
import { QueueDispatcher } from './queue-dispatcher.js';

const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive:true, force:true }); });
async function scenario() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'remote-queue-')); dirs.push(dir);
  const state = { active: true, cleanup: 'lost', queued: true };
  const input = [{ type: 'skill', name: 'sample', path: '/sample' }, { type:'text', text:'a' }];
  const rpc = vi.fn(async (method: string, _params: unknown) => {
    switch (method) {
      case 'thread/queue/list': return { data: state.queued ? [{ id:'q', clientUserMessageId:'u', input }] : [] };
      case 'thread/read': return { thread:{ status:{type:state.active ? 'active':'idle'} } };
      case 'turn/steer': return {};
      case 'thread/queue/delete':
        if (state.cleanup === 'lost') throw Error('synthetic acknowledgement lost');
        if (state.cleanup === 'false') return { deleted:false };
        state.queued = false; return { deleted:true };
      case 'thread/queue/start': state.queued = false; return {};
      default: throw Error('Unexpected call');
    }
  });
  const host = () => new QueueDispatcher(rpc as never, vi.fn(), new QueueStore(dir));
  return { state,rpc,input,host,dir };
}
describe('durable single-owner queue operations', () => {
  it.each(['lost','false'])('does not auto-execute or guide a row again after steer and %s cleanup', async cleanup => {
    const { state,rpc,input,host,dir } = await scenario(); state.cleanup = cleanup;
    const first = host();
    first.rememberInput('thread','u'); await first.track('thread');
    const commands = await Promise.allSettled([first.guide('thread','q','turn','u'),first.guide('thread','q','turn','u')]);
    expect(commands.filter(c => c.status==='fulfilled').map(c => c.value)).toEqual([{ cleanup:'unconfirmed' }]);
    expect(new QueueStore(dir).heldPage('thread',['q','other'])).toEqual(new Set(['q']));
    expect(rpc).toHaveBeenCalledWith('turn/steer', {threadId:'thread',expectedTurnId:'turn',clientUserMessageId:'u',input});
    state.active=false;
    await first.drain('thread');
    const second = host(); await second.recover(); await second.drain('thread');
    await expect(second.start('thread','q')).rejects.toThrow('核对');
    await expect(second.guide('thread','q','turn','u')).rejects.toThrow('核对');
    expect(rpc.mock.calls.filter(([m])=>m==='turn/steer')).toHaveLength(1);
    expect(rpc.mock.calls.filter(([m])=>m==='thread/queue/start')).toHaveLength(0);
  });
  it('does not send during cold reconciliation; a later real completion consumes one known native row', async () => {
    const { host,rpc,state } = await scenario(); const old = host();
    old.rememberInput('thread','u'); await old.track('thread'); state.active=false;
    rpc.mockClear(); const next=host(); await next.recover();
    expect(rpc.mock.calls.map(([m])=>m)).toEqual(['thread/queue/list']);
    await next.recover(); // Another transport attachment alone cannot authorize a cold queue.
    expect(rpc.mock.calls.map(([m]) => m)).toEqual(['thread/queue/list']);
    await next.drain('thread'); await next.drain('thread');
    expect(rpc.mock.calls.filter(([m])=>m==='thread/queue/start')).toHaveLength(1);
  });
  it('does not make native writes when the coordinator storage is unavailable', async () => {
    const { host,rpc,dir }=await scenario(); const q=host();
    await fs.writeFile(path.join(dir,'queue.sqlite'),'invalid');
    await expect(q.guide('thread','q','turn','u')).rejects.toThrow();
    await expect(q.start('thread','q')).rejects.toThrow();
    expect(rpc.mock.calls.every(([m])=>m==='thread/queue/list')).toBe(true);
  });
  it('recovers a queue added immediately before a crash without reissuing the native add', async () => {
    const { host, rpc, state } = await scenario();
    host().rememberInput('thread', 'u'); // No native add acknowledgement or track() callback.
    const reboot = host(); state.active = false;
    await reboot.recover();
    expect(rpc.mock.calls.map(([m]) => m)).toEqual(['thread/queue/list']);
    await reboot.drain('thread'); // A newly observed native completion.
    expect(rpc.mock.calls.filter(([m]) => m === 'thread/queue/start')).toHaveLength(1);
  });
  it.each([true, false])('releases only an explicitly invalid native steer, not a lost response (%s)', async invalid => {
    const { host, rpc, dir, input } = await scenario();
    rpc.mockImplementationOnce(async () => ({data: [{id: 'q', clientUserMessageId:'u',input}]}));
    rpc.mockRejectedValueOnce(invalid ? new NativeRpcError({code: -32602, message:'wrong turn'}) : Error('lost'));
    const queue = host();
    await expect(queue.guide('thread', 'q', 'turn', 'u')).rejects.toThrow(invalid ? 'wrong turn' : 'lost');
    expect(new QueueStore(dir).held('thread','q')).toBe(!invalid);
    if (invalid) await expect(queue.guide('thread', 'q', 'current-turn', 'u')).resolves.toEqual({cleanup:'unconfirmed'});
    else await expect(queue.guide('thread', 'q', 'current-turn', 'u')).rejects.toThrow('Desktop');
    expect(rpc.mock.calls.filter(([m]) => m === 'turn/steer')).toHaveLength(invalid ? 2 : 1);
  });
  it('never guesses an external queue owner or native message body', async () => {
    const { host,rpc,state }=await scenario(); const q=host(); state.active=false;
    await q.track('thread');
    await expect(q.guide('thread','q','turn','other')).rejects.toThrow('未发送');
    expect(rpc.mock.calls.every(([m])=>m==='thread/queue/list')).toBe(true);
  });
});
