import { isAllowedRpcMethod, rpcMethods } from './rpc-methods.js';

export function needsActionIdentity(method: string): boolean {
  if (method === 'remote/queue/steer') return true;
  return isAllowedRpcMethod(method) && rpcMethods[method] === 'write' &&
    method !== 'thread/resume' && method !== 'thread/unsubscribe';
}
