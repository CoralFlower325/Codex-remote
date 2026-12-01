import { createPeerHub } from './peer-hub.js';
import { threadRouter } from './thread-router.js';
import { asyncRoute } from './http-route.js';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { Duplex } from 'node:stream';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import express, { type NextFunction, type Request, type Response } from 'express';
import compression from 'compression';
import { WebSocketServer } from 'ws';
import {
  authFilePath,
  clearSessionCookie,
  isPasswordConfigured,
  issueSession,
  readSessionCookie,
  revokeSessionCookie,
  sessionCookie,
  setPassword,
  verifyPassword
} from './auth.js';
import { codexBridge } from './codex-bridge.js';
import { config } from './config.js';
import { desktopBridge } from './desktop-bridge.js';
import { MetadataReader, readWorkspaceBootstrap } from './bootstrap.js';
import { WorkspaceSnapshots } from './workspace-snapshots.js';
import { ThreadHistoryCache } from './thread-history-cache.js';
import { TerminalManager } from './terminal-manager.js';
import { handleTerminalSocket } from './terminal-socket.js';
import { Automations } from './automations.js';
import { EphemeralChats } from './ephemeral-chats.js';
import { QueueDispatcher } from './queue-dispatcher.js';
import { QueueStore } from './queue-coordination.js';
import { QuestionTracker } from './question-tracker.js';
import { EventJournal } from './event-journal.js';
import { filePreviewRouter } from './file-preview.js';
import { DocumentAttachments, documentAttachmentRouter } from './document-attachments.js';
import { LocalImages, imageExtensions } from './local-images.js';
import { PushNotifications } from './push-notifications.js';
import { httpConnections, type RemotePeer } from './http-connections.js';
import { metadataRouter } from './metadata-router.js';
import { threadDockRouter } from './thread-dock-router.js';
import { historyItemRouter } from './history-item-router.js';
import { SessionConnections } from './session-connections.js';
import { backendUpdateRouter } from './backend-update-router.js';
import { updateClientRouter } from './update-client-router.js';
import { publicClientRouter } from './public-client-router.js';
import { localSetupRequest, LoginBudget } from './request-security.js';
import { apiBoundary, reuseSynchronousRead } from './api-boundary.js';
import { assertTrustedOrigin, UntrustedOriginError } from './origin-policy.js';
import { ActionLedger } from './action-ledger.js';
import { installRotatingConsole } from './logging.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const runtimeRoot = path.resolve(__dirname, '../..');
const { readBuildIdentity } = await import(pathToFileURL(path.join(runtimeRoot, 'desktop/runtime-build.mjs')).href);
const startupBuild = await readBuildIdentity(runtimeRoot, fileURLToPath(import.meta.url)).catch(() => null);
const app = express();
if (process.platform !== 'win32') installRotatingConsole(config.dataDir);
const server = http.createServer(app);
let lanWarning: string | null = null;
const lanServer = (() => {
  if (!config.lanPort) return null;
  if (config.lanCertificate && config.lanKey) {
    try { return https.createServer({ cert: fs.readFileSync(config.lanCertificate), key: fs.readFileSync(config.lanKey),
      minVersion: 'TLSv1.2' }, app); }
    catch { lanWarning = '局域网证书或私钥无法读取，请在主机检查 LAN_CERT_FILE / LAN_KEY_FILE。'; return null; }
  }
  if (config.lanAllowHttp) return http.createServer(app);
  lanWarning = '局域网入口未启用：请配置 HTTPS 证书；仅在可信网络明确接受明文风险时设置 LAN_ALLOW_HTTP=1。';
  return null;
})();
const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 100 * 1024 * 1024,
  perMessageDeflate: {
    serverNoContextTakeover: true,
    clientNoContextTakeover: true,
    threshold: 1024,
    concurrencyLimit: 4
  }
});
const eventJournal = new EventJournal();
const questionTracker = new QuestionTracker();
const localImages = new LocalImages(path.join(config.dataDir, 'image-attachments'));
const metadataReader = new MetadataReader((method, params) => codexBridge.request(method, params));
const workspaceSnapshots = new WorkspaceSnapshots((method, params) => codexBridge.request(method, params));
const historyCache = new ThreadHistoryCache();
const pushNotifications = new PushNotifications(
  config.dataDir,
  config.publicOrigin ?? 'https://example.com',
  threadId => codexBridge.request('thread/read', { threadId, includeTurns: false })
);
const ephemeralChats = new EphemeralChats<RemotePeer>(threadId => codexBridge.request('thread/unsubscribe', { threadId }));
const queueStore = new QueueStore(path.join(config.dataDir, 'queue-coordination'));
const queueDispatcher = new QueueDispatcher(<T,>(method: import('../shared/protocol.js').ClientRpcMethod, params: unknown) =>
  codexBridge.request(method, params) as Promise<T>, (threadId, message) =>
    broadcast({ type: 'error', error: { message: `队列 ${threadId}：${message}` } }), queueStore,
  threadId => broadcast({ type: 'event', method: 'thread/queue/changed', params: { threadId } }));
const automations = new Automations(
  async (method, params) => {
    await codexBridge.ensureStarted();
    return desktopBridge.requestAutomation(method, params);
  }
);
const terminalWss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });
const terminals = new TerminalManager(config.codexWorkdir);
const sessionConnections = new SessionConnections();
const { clients, connectClient, disconnectClient, handleClientMessage, broadcast } = createPeerHub({
  codexBridge, eventJournal, questionTracker, metadataReader, workspaceSnapshots, historyCache,
  ephemeralChats, pushNotifications, queueDispatcher, sessionConnections,
  actionLedger: new ActionLedger(path.join(config.dataDir, 'action-ledger'))
});
terminalWss.on('connection', (socket, req) => {
  sessionConnections.add(socket, () => Boolean(readSessionCookie(req.headers.cookie, req.headers['user-agent'])));
  socket.on('close', () => sessionConnections.delete(socket));
  handleTerminalSocket(socket, terminals, () => sessionConnections.allowed(socket));
});

app.set('trust proxy', config.trustProxy);
app.disable('x-powered-by');
app.use(compression());
const requireAuth = reuseSynchronousRead(checkDevice);
app.use('/api', apiBoundary(requireAuth));
app.use('/api/connection', requireAuth, (req, _res, next) => {
  assertTrustedOrigin(req.get('origin'), allowedOrigins());
  next();
}, express.json({ limit: '100mb' }), httpConnections({
  session: req => readSessionCookie(req.headers.cookie)!.sid,
  connect: (peer, req) => connectClient(peer, () => isAuthenticated(req)),
  disconnect: disconnectClient,
  message: handleClientMessage
}));
app.use(express.json({ limit: '1mb' }));

function isAuthenticated(req: Request): boolean {
  return Boolean(readSessionCookie(req.headers.cookie, req.headers['user-agent']));
}

function isLocalRequest(req: Request): boolean {
  return localSetupRequest(req);
}

function isSecureRequest(req: Request): boolean {
  return req.secure;
}

function allowedOrigins(): string[] {
  const origin = config.publicOrigin;
  const defaults = [
    `http://127.0.0.1:${config.port}`,
    `http://localhost:${config.port}`,
    'http://127.0.0.1:5173',
    'http://localhost:5173'
  ];
  return [...new Set([...(origin ? [origin] : []), ...config.allowedOrigins, ...defaults])];
}

function checkDevice(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store');
  if (!isAuthenticated(req)) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  next();
}

function clientAddress(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

const loginBudget = new LoginBudget();
let settingUp = false;

app.get('/health', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ...(startupBuild && req.get('X-Remote-Build-Check') === '1' && localSetupRequest(req)
      && req.hostname === '127.0.0.1' ? { build: startupBuild } : {}),
    ok: true,
    codex: codexBridge.getStatus(),
    transport: codexBridge.getTransport(),
    passwordConfigured: isPasswordConfigured()
  });
});

app.get(
  '/api/auth/status',
  asyncRoute(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const configured = isPasswordConfigured();
    res.json({
      configured,
      authenticated: isAuthenticated(req),
      setupAllowed: !configured && isLocalRequest(req),
      authFile: isLocalRequest(req) ? authFilePath() : undefined
    });
  })
);

app.post(
  '/api/auth/setup',
  asyncRoute(async (req, res) => {
    assertTrustedOrigin(req.get('origin'), allowedOrigins());
    if (isPasswordConfigured()) {
      res.status(409).json({ error: 'Password is already configured. Use the local CLI to reset it.' });
      return;
    }
    if (!isLocalRequest(req)) {
      res.status(403).json({ error: 'Initial password setup is only allowed from this computer.' });
      return;
    }
    if (settingUp) { res.status(409).json({ error: 'Password setup is already in progress.' }); return; }
    settingUp = true;
    try {
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      await setPassword(password);
    } finally { settingUp = false; }
    const token = issueSession(req.headers['user-agent']);
    res.setHeader('Set-Cookie', sessionCookie(token, isSecureRequest(req)));
    res.json({ ok: true });
  })
);

app.post(
  '/api/auth/login',
  asyncRoute(async (req, res) => {
    assertTrustedOrigin(req.get('origin'), allowedOrigins());
    if (!isPasswordConfigured()) {
      res.status(409).json({ error: 'Password is not configured yet.' });
      return;
    }

    const key = clientAddress(req);
    const budget = loginBudget.begin(key, Date.now(), isLocalRequest(req));
    if ('retryAfter' in budget) {
      res.setHeader('Retry-After', String(budget.retryAfter));
      res.status(429).json({ error: `尝试过于频繁，请在 ${budget.retryAfter} 秒后重试。` });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    let valid = false;
    try { valid = await verifyPassword(password); }
    finally { budget.finish(valid); }
    if (!valid) {
      res.status(401).json({ error: '密码不正确，请重新输入。' });
      return;
    }

    const token = issueSession(req.headers['user-agent']);
    res.setHeader('Set-Cookie', sessionCookie(token, isSecureRequest(req)));
    res.json({ ok: true });
  })
);

app.post(
  '/api/auth/logout',
  asyncRoute(async (req, res) => {
    assertTrustedOrigin(req.get('origin'), allowedOrigins());
    revokeSessionCookie(req.headers.cookie);
    res.setHeader('Set-Cookie', clearSessionCookie(isSecureRequest(req)));
    res.json({ ok: true });
  })
);

app.get(
  '/api/bootstrap',
  asyncRoute(async (req, res) => {
    const configured = isPasswordConfigured();
    const authenticated = isAuthenticated(req);
    const cursor = { epoch: eventJournal.epoch, sequence: eventJournal.sequence };
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      configured,
      authenticated,
      setupAllowed: !configured && isLocalRequest(req),
      workspace: authenticated
        ? { ...await readWorkspaceBootstrap((method, params) =>
          method === 'thread/list' ? workspaceSnapshots.list() : metadataReader.read(method, params)), cursor }
        : null
    });
  })
);

app.get('/api/threads', requireAuth, asyncRoute(async (req, res) => {
  const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : null;
  res.setHeader('Cache-Control', 'no-store');
  res.json(await workspaceSnapshots.list(cursor, req.query.archived === 'true', req.query.fresh === '1'));
}));

app.use('/api/metadata', metadataRouter(requireAuth, metadataReader.read, metadataReader.clear));
let backendUpdater: ReturnType<Parameters<typeof backendUpdateRouter>[2]> | undefined;
app.use('/api/remote-update', backendUpdateRouter(requireAuth, (req, res, next) => {
  // Update mutations require a browser's explicit same-origin JSON request.
  if (!req.is('application/json') || !req.get('origin') || !allowedOrigins().includes(req.get('origin')!)) {
    res.status(403).json({ error: '请从可信的 Remote 网页发起更新。' }); return;
  }
  next();
}, () => backendUpdater ??= import(pathToFileURL(path.resolve(__dirname, '../../scripts/web-update.mjs')).href)
  .then(module => module.createWebUpdater(path.resolve(__dirname, '../..')))));
app.use('/api/thread/dock', threadDockRouter(requireAuth, (method, params) => codexBridge.request(method, params), (thread, ids) => queueStore.heldPage(thread, ids)));
app.use('/api/thread/item', historyItemRouter(requireAuth, (method, params) => codexBridge.request(method, params)));

app.use('/api/notifications', requireAuth, (req, _res, next) => {
  assertTrustedOrigin(req.get('origin'), allowedOrigins());
  next();
}, pushNotifications.router());

app.use('/api/automations', requireAuth, (req, _res, next) => {
  assertTrustedOrigin(req.get('origin'), allowedOrigins());
  next();
}, automations.router());

app.get('/api/connections', requireAuth, (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    publicOrigin: config.publicOrigin,
    publicOrigins: config.publicOrigins,
    lanOrigins: lanServer?.listening ? config.lanOrigins : [],
    lanWarning
  });
});

app.get(
  '/api/desktop/status',
  requireAuth,
  asyncRoute(async (_req, res) => {
    res.json(await desktopBridge.getStatus());
  })
);

app.get(
  '/api/side-chat',
  requireAuth,
  asyncRoute((req, res) => {
    const snapshot = ephemeralChats.snapshot(String(req.query.threadId ?? ''));
    if (!snapshot) { res.status(404).json({ error: 'Temporary chat is no longer available.' }); return; }
    res.setHeader('Cache-Control', 'no-store');
    res.json(snapshot);
  })
);

app.use(threadRouter({ requireAuth, codexBridge, workspaceSnapshots, pushNotifications,
  localImages, recordQuestions, reportImageFailure, config, historyCache }));

app.use('/api/file-preview', filePreviewRouter(requireAuth, undefined, isAuthenticated));
app.use('/api/attachments', documentAttachmentRouter(requireAuth, (req, res, next) => {
  if (!req.get('origin') || !allowedOrigins().includes(req.get('origin')!)) {
    res.status(403).json({ error: '不受信任的上传来源。' }); return;
  }
  next();
}, new DocumentAttachments(path.join(config.dataDir, 'document-attachments'))));

app.get(
  '/api/local-image',
  requireAuth,
  asyncRoute(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const requestedPath = typeof req.query.path === 'string' ? req.query.path.trim() : '';
    if (!requestedPath) {
      res.status(400).json({ error: 'path is required.' });
      return;
    }
    const imagePath = path.resolve(requestedPath);
    const extension = path.extname(imagePath).toLowerCase();
    if (!imageExtensions.has(extension)) {
      res.status(415).json({ error: 'Only local image files are supported.' });
      return;
    }
    const retained = await localImages.resolve(imagePath);
    if (!retained) {
      res.status(404).json({ error: 'Local image was not found.' });
      return;
    }
    res.sendFile(retained);
  })
);

const handleUpgrade = (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws' && url.pathname !== '/ws/terminal') {
      socket.destroy();
      return;
    }

    const origin = req.headers.origin;
    if (origin && !allowedOrigins().includes(origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    if (!readSessionCookie(req.headers.cookie, req.headers['user-agent'])) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const target = url.pathname === '/ws/terminal' ? terminalWss : wss;
    target.handleUpgrade(req, socket, head, (ws) => {
      target.emit('connection', ws, req);
    });
  } catch {
    socket.destroy();
  }
};
server.on('upgrade', handleUpgrade);
lanServer?.on('upgrade', handleUpgrade);

wss.on('connection', (socket, req) => {
  connectClient(socket, () => Boolean(readSessionCookie(req.headers.cookie, req.headers['user-agent'])));
  socket.on('message', (data) => {
    void handleClientMessage(socket, data.toString()).catch(() => socket.close(1011, 'Message handling failed'));
  });
  socket.on('error', () => disconnectClient(socket));
  socket.on('close', () => disconnectClient(socket));
});

function recordQuestions(threadId: string, items: unknown[]): void {
  if (questionTracker.ingest(threadId, items)) {
    broadcast({ type: 'questions.snapshot', counts: questionTracker.snapshot() });
  }
}

codexBridge.on('event', ({ method, params }) => {
  const questionEvent = /^(item|turn)\/(started|completed)$/.test(method);
  const questionThreadId = typeof params?.threadId === 'string' ? params.threadId : '';
  const previousQuestions = questionEvent ? questionTracker.pendingIds(questionThreadId) : new Set<string>();
  if (questionTracker.event(method, params ?? {})) {
    broadcast({ type: 'questions.snapshot', counts: questionTracker.snapshot() });
  }
  if (questionEvent) {
    const added = [...questionTracker.pendingIds(questionThreadId)].filter(id => !previousQuestions.has(id));
    if (added.length) void pushNotifications.notifyQuestions(params ?? {}, added);
  }
  workspaceSnapshots.event(method, params ?? {});
  historyCache.event(method, params ?? {});
  if (method === 'item/started' || method === 'item/completed') {
    void localImages.remember(params?.item).catch(reportImageFailure);
  }
  if (method === 'turn/completed') {
    for (const item of params?.turn?.items ?? []) void localImages.remember(item).catch(reportImageFailure);
    void pushNotifications.notifyTurn(params ?? {});
  }
  ephemeralChats.record(method, params ?? {});
  broadcast({ type: 'event', method, params });
  if (method === 'turn/completed' && params?.threadId) void queueDispatcher.drain(params.threadId);
});

function reportImageFailure(): void {
  console.warn('Could not retain a local image attachment.');
}
codexBridge.on('server-request', ({ requestId, method, params }) => {
  broadcast({ type: 'server.request', requestId, method, params });
  void pushNotifications.notifyApproval(params ?? {}, method);
});
// A quick native reconnect stays visually ready, but the browser journal cannot
// prove continuity across two Desktop subscriptions. Keep the browser cursor and
// send an ordered reconciliation hint (including to temporarily detached peers).
codexBridge.on('source-gap', (generation: number) => {
  workspaceSnapshots.clear();
  historyCache.clear();
  broadcast({ type: 'server.request.snapshot', requests: codexBridge.getPendingServerRequests() });
  broadcast({ type: 'event', method: 'remote/sourceGap', params: { generation } });
});
let bridgeWasReady = codexBridge.getStatus() === 'ready';
codexBridge.on('status', (status) => {
  if (status === 'ready') void queueDispatcher.recover().catch(() => console.warn('[queue] Pending queues could not be reconciled.'));
  if (status !== 'ready' && bridgeWasReady) {
    eventJournal.reset();
    metadataReader.clear();
    workspaceSnapshots.clear();
    historyCache.clear();
  }
  bridgeWasReady = status === 'ready';
  broadcast({ type: 'bridge.status', status });
});
codexBridge.on('resolved', (requestId) => broadcast({ type: 'server.request.resolved', requestId }));
codexBridge.on('stderr', (message: string) => {
  console.warn('[codex app-server]', message);
});

const productionClientDir = path.resolve(__dirname, '../../dist/client');
if (fs.existsSync(productionClientDir)) {
  app.use('/remote-client', updateClientRouter(productionClientDir));
  app.use(publicClientRouter(productionClientDir));
}

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = error instanceof Error ? error.message : String(error);
  if (!(error instanceof UntrustedOriginError)) console.error('[request]', message);
  res.status(error instanceof UntrustedOriginError ? error.status : 500).json({ error: message });
});

lanServer?.on('error', error => { console.error('[LAN]', error.message); });
if (lanWarning) console.error('[LAN]', lanWarning);
lanServer?.listen(config.lanPort, '0.0.0.0', () => {
  console.log(`Codex Remote LAN: ${config.lanOrigins.join(', ')}`);
});
server.listen(config.port, config.host, () => {
  console.log(`Codex Remote listening on http://${config.host}:${config.port}`);
  console.log(`Codex binary: ${codexBridge.getBinary()}`);
  console.log(`Auth file: ${authFilePath()}`);
  void codexBridge.ensureStarted().catch((error) => {
    console.error('[codex] Failed to start app-server:', error instanceof Error ? error.message : String(error));
  });
});

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

function shutdown(): void {
  sessionConnections.dispose();
  for (const client of terminalWss.clients) client.close();
  terminals.dispose();
  for (const client of clients) client.close();
  codexBridge.shutdown();
  lanServer?.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
