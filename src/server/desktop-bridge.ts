import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { WebSocket } from 'ws';
import { NativeRpcError } from '../shared/native-error.js';
import { readFile } from 'node:fs/promises';
import { automationMethods, type AutomationMethod } from '../shared/automation-schedule.js';
import { isAllowedRpcMethod, rpcMethods } from '../shared/rpc-methods.js';
import { discoverDesktopDebugPorts } from './desktop-debug-port.js';

interface DebugTarget {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

export interface DesktopWindowStatus {
  available: boolean;
  title: string | null;
  url: string | null;
  composerFound: boolean;
  composerText: string;
}

interface Pending {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
}

interface RelayTransfer {
  parts: Array<string | undefined>;
  received: number;
  bytes: number;
  updatedAt: number;
}

const DEFAULT_DEBUG_PORT = 9229;
const configuredDebugPorts = (process.env.CODEX_DESKTOP_DEBUG_PORT ?? '')
  .split(',').map(value => Number.parseInt(value.trim(), 10))
  .filter(port => Number.isInteger(port) && port > 0 && port <= 65_535);
const DEBUG_PORTS = [...new Set([...configuredDebugPorts, DEFAULT_DEBUG_PORT])];
const BINDING = '__codexRemoteRelay';
const MAX_NATIVE_RESPONSE_BYTES = 100 * 1024 * 1024;
const MAX_PENDING_RELAY_BYTES = 128 * 1024 * 1024;
const MAX_RELAY_CHUNK_LENGTH = 512 * 1024;
const MAX_RELAY_CHUNKS = 2048;
const MAX_PENDING_RELAY_TRANSFERS = 8;
const MAX_COMPLETED_RELAY_TRANSFERS = 256;
const RELAY_TRANSFER_TTL_MS = 60_000;
const responseDeadline = Number(process.env.CODEX_DESKTOP_RPC_TIMEOUT_MS);
const DEFAULT_RESPONSE_TIMEOUT = Number.isFinite(responseDeadline) && responseDeadline >= 1000 && responseDeadline <= 120_000
  ? responseDeadline : 30_000;
const record = (value: unknown): value is Record<string, any> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const identifier = (value: unknown): value is string | number =>
  typeof value === 'string' && value.length > 0 && value.length <= 1024 ||
  typeof value === 'number' && Number.isSafeInteger(value);

function validDebugSocket(value: string, port: number): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'ws:' && url.hostname === '127.0.0.1' &&
      url.port === String(port) && !url.username && !url.password &&
      url.pathname.startsWith('/devtools/page/');
  } catch {
    return false;
  }
}

function transportError(method: string, error: Error): Error {
  if (error instanceof NativeRpcError || isAllowedRpcMethod(method) && rpcMethods[method] === 'read') return error;
  return new Error('与 Desktop 的连接中断或响应超时，操作结果无法确认。请先核对会话或原生运行记录，不要直接重复提交。', { cause: error });
}
const INSTALL_RELAY = `(() => {
  if (!window.electronBridge?.sendMessageFromView) return false;
  window.__codexRemotePendingRequests ??= new Map();
  window.__codexRemoteRelayTransfer ??= 0;
  const sendRelay = (value) => {
    const payload = JSON.stringify(value);
    const chunkLength = 64 * 1024;
    if (payload.length <= chunkLength) {
      window.${BINDING}(payload);
      return;
    }
    const transferId = Date.now().toString(36) + ':' + (++window.__codexRemoteRelayTransfer);
    const total = Math.ceil(payload.length / chunkLength);
    for (let index = 0; index < total; index++) {
      window.${BINDING}(JSON.stringify({
        type: 'relay-chunk',
        transferId,
        index,
        total,
        chunk: payload.slice(index * chunkLength, (index + 1) * chunkLength)
      }));
    }
  };
  if (window.__codexRemoteRelayListener) {
    window.removeEventListener('message', window.__codexRemoteRelayListener);
  }
  window.__codexRemoteRelayListener = (event) => {
    const data = event.data;
    if (!data || data.hostId !== 'local') return;
    if (data.type === 'mcp-request' && data.request && data.request.id != null) {
      window.__codexRemotePendingRequests.set(data.request.id, data.request);
    }
    if (data.type === 'mcp-notification' && data.method === 'serverRequest/resolved' && data.params) {
      window.__codexRemotePendingRequests.delete(data.params.requestId);
    }
    if (data.type === 'mcp-notification' ||
        data.type === 'mcp-request' ||
        (data.type === 'mcp-response' &&
         String(data.message?.id).startsWith('codex-remote:'))) {
      sendRelay(data);
    }
  };
  window.addEventListener('message', window.__codexRemoteRelayListener);
  return [...window.__codexRemotePendingRequests.values()];
})()`;

export class DesktopBridge extends EventEmitter {
  private socket: WebSocket | null = null;
  private connecting: Promise<boolean> | null = null;
  private nextId = 0;
  private commands = new Map<number, Pending>();
  private requests = new Map<string, Pending>();
  private requestMethods = new Map<string, string>();
  private relayTransfers = new Map<string, RelayTransfer>();
  private completedRelayTransfers = new Map<string, number>();
  private approvals = new Map<string, { method: string; params: any; nativeId: string | number }>();
  private approvalClaims = new Set<string>();
  private retryAfter = 0;
  private closed = false;
  private readonly debugPorts: number[];
  private activePort: number | null = null;
  private discoveredPorts: number[] = [];
  private discoveryCheckedAt = 0;
  private lastActivity = 'connect';
  private useHost = false;
  private checkTimer: ReturnType<typeof setTimeout> | undefined;
  private lastRead = 0;
  private verified = false;

  sessionReady(): boolean { return this.verified && this.isConnected(); }

  private async checkSession(socket: WebSocket): Promise<void> {
    if (socket !== this.socket || this.closed) return;
    if (!this.verified || Date.now() - this.lastRead >= 12_000) {
      const page = await this.request('thread/list', {
        limit: 1, useStateDbOnly: true, modelProviders: [], archived: false
      }, 5000);
      if (!record(page) || !Array.isArray(page.data)) throw new Error('Invalid Desktop session page.');
    }
    if (socket !== this.socket || this.closed) throw new Error('Desktop connection changed.');
    this.verified = true;
    this.checkTimer = setTimeout(() => {
      void this.checkSession(socket).catch(() => {
        this.disconnectSocket(socket, new Error('Desktop session read failed.'));
      });
    }, 12_000);
    this.checkTimer.unref();
  }

  constructor(debugPorts: number | number[] = DEBUG_PORTS, private readonly commandTimeoutMs = 5000,
    private readonly responseTimeoutMs = DEFAULT_RESPONSE_TIMEOUT,
    private readonly discoverDebugPorts = discoverDesktopDebugPorts) {
    super();
    this.debugPorts = [...new Set(Array.isArray(debugPorts) ? debugPorts : [debugPorts])]
      .filter(port => Number.isInteger(port) && port > 0 && port <= 65_535);
  }

  isConnected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  async connect(): Promise<boolean> {
    if (this.closed) return false;
    if (this.connecting) return this.connecting;
    if (this.isConnected()) return true;
    if (Date.now() < this.retryAfter) return false;
    this.connecting = this.open().catch(() => {
      const socket = this.socket;
      if (socket) this.disconnectSocket(socket, new Error('Codex Desktop connection failed.'));
      this.retryAfter = Date.now() + 3000;
      return false;
    }).finally(() => { this.connecting = null; });
    return this.connecting;
  }

  private async open(): Promise<boolean> {
    if (Date.now() - this.discoveryCheckedAt >= 3000) {
      this.discoveredPorts = await this.discoverDebugPorts().catch(() => []);
      this.discoveryCheckedAt = Date.now();
    }
    const orderedPorts = [...new Set([
      ...(this.activePort ? [this.activePort] : []),
      ...this.discoveredPorts,
      ...this.debugPorts
    ])];
    let port: number | null = null;
    let page: DebugTarget | undefined;
    for (const candidate of orderedPorts) {
      try {
        const response = await fetch(`http://127.0.0.1:${candidate}/json/list`, {
          signal: AbortSignal.timeout(1500)
        });
        if (!response.ok) continue;
        const targets = await response.json() as DebugTarget[];
        const pages = targets.filter(target => target.type === 'page' && target.url.includes('app://-/index.html'));
        const match = pages.find(target => target.url === 'app://-/index.html') ??
          pages.find(target => !target.url.includes('spotlight') && !target.url.includes('avatar-overlay')) ??
          pages[0];
        if (!match || !validDebugSocket(match.webSocketDebuggerUrl, candidate)) continue;
        port = candidate;
        page = match;
        break;
      } catch {
        continue;
      }
    }
    if (port === null || !page) return false;
    if (this.activePort !== port) {
      console.debug('[desktop-bridge] debug target selected', { port, url: page.url });
    }
    this.activePort = port;
    const socket = new WebSocket(page.webSocketDebuggerUrl, { maxPayload: 16 * 1024 * 1024 });
    this.socket = socket;
    socket.on('message', (raw) => {
      if (this.socket !== socket) return;
      try { this.handleMessage(JSON.parse(String(raw))); }
      catch (error) {
        const detail = error instanceof Error && error.message ? `：${error.message}` : '';
        this.disconnectSocket(socket, new Error(`Desktop 桥接收到无效数据，已断开并等待重新连接${detail}`));
      }
    });
    socket.on('error', (error) => {
      console.warn('[desktop-bridge] socket error', { message: error.message });
      socket.close();
    });
    socket.on('close', (code, reason) => {
      const detail = reason.length > 0 ? reason.toString().slice(0, 200) : '';
      this.disconnectSocket(socket, new Error('Codex Desktop connection closed.'), { code, detail });
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { socket.terminate(); reject(new Error('Desktop connection timed out.')); }, 2000);
      socket.once('open', () => { clearTimeout(timer); resolve(); });
      socket.once('error', (error) => { clearTimeout(timer); reject(error); });
    });
    await this.call('Runtime.enable');
    await this.call('Runtime.addBinding', { name: BINDING });
    const installed = await this.evaluate(INSTALL_RELAY);
    if (!Array.isArray(installed)) throw new Error('Codex Desktop RPC bridge is unavailable.');
    for (const request of installed) this.retainApproval(request);
    const script = await readFile(new URL('../../dist/desktop-relay/app-server.js', import.meta.url), 'utf8');
    // Negotiate before sending anything. Only a read may test the older transport.
    const transport = await this.evaluate(`${script}\nwindow.__codexRemoteHost(null).catch(() => 'legacy')`);
    this.useHost = transport === 'host';
    await this.checkSession(socket);
    this.emit('connected');
    return true;
  }

  private async dispatch(message: object): Promise<void> {
    const send = this.useHost ? 'window.__codexRemoteHost' : 'window.electronBridge.sendMessageFromView';
    const reply = await this.evaluate(`${send}(${JSON.stringify(message)})`);
    if (this.useHost && reply?.type === 'mcp-response') this.handleRelay(reply);
  }

  async request(method: string, params: unknown, timeout = this.responseTimeoutMs): Promise<unknown> {
    if (!this.isConnected()) throw new Error('Codex Desktop is not connected.');
    this.lastActivity = method;
    const id = `codex-remote:${randomUUID()}`;
    const readOnly = isAllowedRpcMethod(method) && rpcMethods[method] === 'read';
    const result = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (readOnly) {
          const pending = this.requests.get(id);
          if (!pending) return;
          this.requests.delete(id);
          this.requestMethods.delete(id);
          console.warn(`[desktop-bridge] native read timed out { method: '${method}' }`);
          pending.reject(new Error(`Desktop native read timed out: ${method}`));
          return;
        }
        const socket = this.socket;
        if (socket) this.disconnectSocket(socket, new Error('Desktop 响应超时，请重新连接后核对状态。'));
      }, timeout);
      this.requests.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          if (['thread/list', 'thread/read', 'thread/items/list'].includes(method)) this.lastRead = Date.now();
          resolve(value);
        },
        reject: (error) => { clearTimeout(timer); reject(transportError(method, error)); }
      });
      this.requestMethods.set(id, method);
    });
    // Use the desktop's owning App Server for visible and background tasks alike.
    void this.dispatch({
      type: 'mcp-request',
      hostId: 'local',
      request: { id, method, params },
      priority: 'interactive',
      source: 'thread'
    }).catch((error) => {
      this.requests.get(id)?.reject(error);
      this.requests.delete(id);
      this.requestMethods.delete(id);
    });
    return result;
  }

  async requestAutomation(method: AutomationMethod, params?: unknown): Promise<unknown> {
    if (!automationMethods.includes(method)) throw new Error('Automation method is not allowed.');
    if (!this.isConnected()) throw new Error('Codex Desktop 未连接，自动任务暂不可用。');
    const script = await readFile(new URL('../../dist/desktop-relay/automations.js', import.meta.url), 'utf8');
    let response: { ok: boolean; result?: unknown; error?: string };
    try {
      response = await this.evaluate(`${script}\nwindow.__codexRemoteAutomationRequest(${JSON.stringify(method)},${JSON.stringify(params ?? null)})`,
        method === 'list' || method === 'readHistory' ? 10_000 : 120_000);
    } catch {
      throw new Error(method === 'list' || method === 'readHistory'
        ? 'Codex Desktop 自动任务读取失败，请重新连接后重试。'
        : '与 Desktop 的连接中断，操作结果无法确认。请检查原生任务及运行记录，不要直接重复操作。');
    }
    if (!response || response.ok !== true) throw new Error(response?.error || '原生自动任务接口不可用。');
    return response.result;
  }

  getPendingServerRequests() {
    return [...this.approvals].map(([requestId, { method, params }]) => ({ requestId, method, params }));
  }

  async respondToServerRequest(requestId: string, result?: unknown, error?: unknown): Promise<void> {
    const approval = this.approvals.get(requestId);
    if (!approval) throw new Error('Approval request is no longer active.');
    if (!this.isConnected()) throw new Error('Desktop 未连接，请先恢复连接。');
    if (this.approvalClaims.has(requestId)) throw new Error('这项审批已提交或正在确认，请在 Desktop 核对结果，不要重复操作。');
    // Claim before yielding. An interrupted response must not be replayed by a
    // second viewer or by a restored pending-request snapshot.
    this.approvalClaims.add(requestId);
    try {
      await this.dispatch({
        type: 'mcp-response',
        hostId: 'local',
        threadId: approval.params?.threadId,
        response: { id: approval.nativeId, ...(error ? { error } : { result: result ?? {} }) }
      });
      this.approvals.delete(requestId);
    } catch (cause) {
      throw new Error('审批结果无法确认，请在 Desktop 核对处理，不要重复提交。', { cause });
    }
  }

  async getStatus(): Promise<DesktopWindowStatus> {
    if (!await this.connect()) {
      return { available: false, title: null, url: null, composerFound: false, composerText: '' };
    }
    const state = await this.evaluate(`(() => {
      const composer = document.querySelector('[role="textbox"]');
      return { title: document.title, url: location.href, composerFound: Boolean(composer),
        composerText: composer?.innerText || '' };
    })()`);
    return { available: true, ...state };
  }

  shutdown(): void {
    this.closed = true;
    if (this.isConnected()) {
      void this.evaluate(`window.removeEventListener('message', window.__codexRemoteRelayListener)`)
        .finally(() => this.socket?.close()).catch(() => undefined);
    } else {
      this.socket?.close();
    }
  }

  private async evaluate(expression: string, timeoutMs = this.commandTimeoutMs): Promise<any> {
    const result = await this.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result?.value;
  }

  private call(method: string, params: unknown = {}, timeoutMs = 5000): Promise<any> {
    const id = ++this.nextId;
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Codex Desktop is not connected.'));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.commands.delete(id);
        const error = new Error(`Desktop command timed out: ${method}`);
        this.disconnectSocket(socket, error);
        reject(error);
      }, timeoutMs);
      this.commands.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); }
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  private disconnectSocket(socket: WebSocket, error: Error,
    close: { code: number; detail: string } | null = null): void {
    if (this.socket !== socket) return;
    this.socket = null;
    clearTimeout(this.checkTimer);
    this.verified = false;
    try { socket.close(); } catch { /* Already closed. */ }
    const pendingCommands = this.commands.size;
    const pendingRequests = this.requests.size;
    for (const pending of [...this.commands.values(), ...this.requests.values()]) pending.reject(error);
    this.commands.clear();
    this.requests.clear();
    this.requestMethods.clear();
    this.relayTransfers.clear();
    this.completedRelayTransfers.clear();
    this.approvals.clear();
    console.debug('[desktop-bridge] disconnected', {
      message: error.message,
      closeCode: close?.code ?? null,
      closeReason: close?.detail || null,
      pendingCommands,
      pendingRequests,
      lastActivity: this.lastActivity
    });
    this.emit('disconnected');
  }

  private handleMessage(message: any): void {
    if (!record(message)) throw new Error('Invalid CDP message.');
    if (message.id !== undefined) {
      if (!Number.isSafeInteger(message.id) || message.error !== undefined &&
        (!record(message.error) || typeof message.error.message !== 'string')) throw new Error('Invalid CDP response.');
      const pending = this.commands.get(message.id);
      this.commands.delete(message.id);
      if (message.error) pending?.reject(new Error(message.error.message));
      else pending?.resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.executionContextsCleared') {
      this.socket?.close();
      return;
    }
    if (message.method !== 'Runtime.bindingCalled') return;
    if (!record(message.params) || typeof message.params.name !== 'string') throw new Error('Invalid binding event.');
    if (message.params.name !== BINDING) return;
    if (typeof message.params.payload !== 'string') throw new Error('Invalid binding payload.');
    const payload = this.acceptRelayPayload(message.params.payload);
    if (payload === null) return;
    this.handleRelay(JSON.parse(payload));
  }

  private handleRelay(data: unknown): void {
    if (!record(data)) throw new Error('Invalid relay payload.');
    if (data.type === 'mcp-notification') {
      if (typeof data.method !== 'string' || data.params !== undefined && !record(data.params)) throw new Error('Invalid notification.');
      if (data.method === 'serverRequest/resolved') {
        if (!identifier(data.params?.requestId)) throw new Error('Invalid resolved request.');
        const requestId = `desktop:${data.params.requestId}`;
        this.approvals.delete(requestId);
        this.approvalClaims.delete(requestId);
        this.emit('resolved', requestId);
      }
      this.emit('event', { method: data.method, params: data.params });
      return;
    }
    if (data.type === 'mcp-request') {
      this.retainApproval(data.request);
    } else if (data.type === 'mcp-response') {
      const response = data.message;
      if (!record(response) || !identifier(response.id) || response.error !== undefined &&
        (!record(response.error) || typeof response.error.message !== 'string')) throw new Error('Invalid native response.');
      const requestId = String(response.id);
      const pending = this.requests.get(requestId);
      this.requests.delete(requestId);
      this.requestMethods.delete(requestId);
      if (response.error) pending?.reject(new NativeRpcError(response.error));
      else pending?.resolve(response.result);
    }
  }

  private acceptRelayPayload(payload: string): string | null {
    let data: unknown;
    try { data = JSON.parse(payload); } catch { throw new Error('Invalid relay payload.'); }
    if (!record(data) || data.type !== 'relay-chunk') return payload;
    const { transferId, index, total, chunk } = data;
    if (typeof transferId !== 'string' || transferId.length === 0 || transferId.length > 128 ||
        !Number.isSafeInteger(total) || total < 2 || total > MAX_RELAY_CHUNKS ||
        !Number.isSafeInteger(index) || index < 0 || index >= total ||
        typeof chunk !== 'string' || chunk.length > MAX_RELAY_CHUNK_LENGTH) {
      throw new Error('Invalid relay chunk.');
    }
    const now = Date.now();
    for (const [key, value] of this.relayTransfers) {
      if (now - value.updatedAt > RELAY_TRANSFER_TTL_MS) this.relayTransfers.delete(key);
    }
    for (const [key, completedAt] of this.completedRelayTransfers) {
      if (now - completedAt > RELAY_TRANSFER_TTL_MS) this.completedRelayTransfers.delete(key);
    }
    if (this.completedRelayTransfers.has(transferId)) return null;
    let transfer = this.relayTransfers.get(transferId);
    if (!transfer) {
      if (this.relayTransfers.size >= MAX_PENDING_RELAY_TRANSFERS) {
        throw new Error('Too many pending relay responses.');
      }
      transfer = { parts: Array.from({ length: total }), received: 0, bytes: 0, updatedAt: now };
      this.relayTransfers.set(transferId, transfer);
    }
    if (transfer.parts.length !== total) {
      throw new Error('Invalid relay chunk sequence.');
    }
    if (transfer.parts[index] !== undefined) {
      if (transfer.parts[index] === chunk) {
        transfer.updatedAt = now;
        return null;
      }
      throw new Error('Conflicting relay chunk.');
    }
    const chunkBytes = Buffer.byteLength(chunk);
    const pendingBytes = [...this.relayTransfers.values()]
      .reduce((sum, value) => sum + value.bytes, 0);
    if (pendingBytes + chunkBytes > MAX_PENDING_RELAY_BYTES) {
      this.relayTransfers.delete(transferId);
      throw new Error('Pending relay responses are too large.');
    }
    transfer.parts[index] = chunk;
    transfer.received += 1;
    transfer.bytes += chunkBytes;
    transfer.updatedAt = now;
    if (transfer.bytes > MAX_NATIVE_RESPONSE_BYTES) {
      this.relayTransfers.delete(transferId);
      throw new Error('Relay response is too large.');
    }
    if (transfer.received !== total) return null;
    this.relayTransfers.delete(transferId);
    this.completedRelayTransfers.set(transferId, now);
    while (this.completedRelayTransfers.size > MAX_COMPLETED_RELAY_TRANSFERS) {
      this.completedRelayTransfers.delete(this.completedRelayTransfers.keys().next().value!);
    }
    return transfer.parts.join('');
  }

  private retainApproval(request: { id: string | number; method: string; params: unknown }): void {
    if (!record(request) || !identifier(request.id) || typeof request.method !== 'string' ||
      !record(request.params)) throw new Error('Invalid approval request.');
    const requestId = `desktop:${request.id}`;
    this.approvals.set(requestId, { method: request.method, params: request.params, nativeId: request.id });
    this.emit('server-request', { requestId, method: request.method, params: request.params });
  }
}

export const desktopBridge = new DesktopBridge();
