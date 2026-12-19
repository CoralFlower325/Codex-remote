import { Router, type RequestHandler } from 'express';
import type { CodexBridge } from './codex-bridge.js';
import type { WorkspaceSnapshots } from './workspace-snapshots.js';
import type { PushNotifications } from './push-notifications.js';
import type { LocalImages } from './local-images.js';
import { permissionProfileId, type PermissionProfile, type PermissionSettings } from '../shared/permissions.js';
import { isTaskThread } from '../shared/thread-source.js';
import { readConversationHistoryPage, readThreadHistoryAround, readThreadHistoryPage, readThreadOutline,
  readThreadHistoryFromItem } from './thread-history.js';
import { readThreadTimings } from './thread-open.js';
import { readThreadSummaryPage } from './thread-summary.js';
import type { ThreadHistoryCache } from './thread-history-cache.js';
import { withReadDeadline } from './bootstrap.js';
import { asyncRoute } from './http-route.js';

interface ThreadServices {
  requireAuth: RequestHandler;
  codexBridge: Pick<CodexBridge, 'request'>;
  workspaceSnapshots: Pick<WorkspaceSnapshots, 'open' | 'readTimings'>;
  pushNotifications: Pick<PushNotifications, 'watch'>;
  localImages: Pick<LocalImages, 'remember'>;
  recordQuestions(threadId: string, items: unknown[]): void;
  reportImageFailure(): void;
  config: { codexWorkdir: string };
  historyCache?: Pick<ThreadHistoryCache, 'historyPage' | 'timingsPage' | 'prewarm' | 'trackForeground'> & Partial<Pick<ThreadHistoryCache, 'successors'>>;
}

export function threadRouter({ requireAuth, codexBridge, workspaceSnapshots,
  pushNotifications, localImages, recordQuestions, reportImageFailure, config, historyCache }: ThreadServices) {
  const bridgeRequest = (method: import('../shared/protocol.js').ClientRpcMethod, params: unknown) =>
    codexBridge.request(method, params);
  const foreground = <T>(work: () => Promise<T>): Promise<T> =>
    historyCache ? historyCache.trackForeground(work) : work();
  const app = Router();
  app.get(
    '/api/thread/open',
    requireAuth,
    asyncRoute(async (req, res) => {
      const threadId = typeof req.query.threadId === 'string' ? req.query.threadId.trim() : '';
      if (!threadId) {
        res.status(400).json({ error: 'threadId is required.' });
        return;
      }
      const mode = req.query.mode === 'new' || req.query.mode === 'read' ? req.query.mode : 'resume';
      res.setHeader('Cache-Control', 'no-store');
      const result = await foreground(() => workspaceSnapshots.open(threadId, mode, req.query.fresh === '1'));
      // Fill completed history behind the reader; foreground reads keep
      // priority and the walk stops at the retained-window bound.
      if (historyCache && mode !== 'new') historyCache.prewarm(bridgeRequest, threadId, result.nextCursor);
      const thread = (result.result as { thread?: { id: string; source?: unknown; ephemeral?: boolean } }).thread;
      if (thread && isTaskThread(thread)) pushNotifications.watch(thread.id);
      recordQuestions(threadId, result.items.map(entry => entry.item));
      for (const entry of result.items) void localImages.remember(entry.item).catch(reportImageFailure);
      if (!res.destroyed) res.json(result);
    })
  );

  app.get('/api/thread/summary', requireAuth, asyncRoute(async (req, res) => {
    const threadId = typeof req.query.threadId === 'string' ? req.query.threadId.trim() : '';
    if (!threadId) { res.status(400).json({ error: 'threadId is required.' }); return; }
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : null;
    const attachmentCursor = typeof req.query.attachmentsCursor === 'string' ? req.query.attachmentsCursor : null;
    res.json(await withReadDeadline(readThreadSummaryPage(
      (method, params) => codexBridge.request(method, params), threadId, cursor, attachmentCursor,
      req.query.attachmentsOnly === '1'
    )));
  }));

  app.get('/api/thread/timings', requireAuth, asyncRoute(async (req, res) => {
    const threadId = typeof req.query.threadId === 'string' ? req.query.threadId.trim() : '';
    if (!threadId) { res.status(400).json({ error: 'threadId is required.' }); return; }
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : null;
    res.json(await (cursor ? withReadDeadline(historyCache
      ? foreground(() => historyCache.timingsPage(bridgeRequest, threadId, cursor))
      : readThreadTimings(bridgeRequest, threadId, cursor)
    ) : workspaceSnapshots.readTimings(threadId, req.query.fresh === '1')));
  }));

  app.get(
    '/api/thread/history',
    requireAuth,
    asyncRoute(async (req, res) => {
      const threadId = typeof req.query.threadId === 'string' ? req.query.threadId.trim() : '';
      if (!threadId) {
        res.status(400).json({ error: 'threadId is required.' });
        return;
      }
      const direction = typeof req.query.after === 'string' || typeof req.query.afterItem === 'string' ? 'asc' : 'desc';
      const cursor = typeof req.query.after === 'string' ? req.query.after : typeof req.query.before === 'string' ? req.query.before : null;
      const limitValue =
        typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 200;
      const limit = Number.isFinite(limitValue) ? Math.min(400, Math.max(1, limitValue)) : 200;
      res.setHeader('Cache-Control', 'no-store');
      const request = (method: import('../shared/protocol.js').ClientRpcMethod, params: unknown) => codexBridge.request(method, params);
      const item = req.query.afterItem ?? req.query.beforeItem;
      if (item !== undefined && (typeof item !== 'string' || !item || item.length > 1024 ||
          typeof req.query.turnId !== 'string' || !req.query.turnId || req.query.turnId.length > 1024 ||
          req.query.afterItem !== undefined && req.query.beforeItem !== undefined)) {
        res.status(400).json({ error: 'A single item anchor and turnId are required.' }); return;
      }
      const conversation = cursor !== null && direction === 'desc' && req.query.conversation === '1';
      const result = await withReadDeadline(typeof item === 'string'
        ? readThreadHistoryFromItem(request, threadId, req.query.turnId as string, item, limit, direction)
        : historyCache && cursor && direction === 'desc'
        ? foreground(() => historyCache.historyPage(request, threadId, cursor,
            conversation ? Math.min(limit, 100) : limit, conversation))
        : conversation
        ? readConversationHistoryPage(request, threadId, cursor, Math.min(limit, 100))
        : readThreadHistoryPage(request, threadId, cursor, limit, direction));
      const ahead = req.query.lookahead === '2' ? 2 : req.query.lookahead === '1' ? 1 : 0;
      const successors = ahead && conversation && !item && !('continuationError' in result)
        ? historyCache?.successors?.(threadId, result.nextCursor, Math.min(limit, 100), ahead) ?? [] : [];
      for (const page of [result, ...successors]) {
        recordQuestions(threadId, page.items.map(entry => entry.item));
        for (const entry of page.items) void localImages.remember(entry.item).catch(reportImageFailure);
      }
      res.json(successors.length ? { ...result, successors } : result);
    })
  );

  app.get(
    '/api/thread/outline',
    requireAuth,
    asyncRoute(async (req, res) => {
      const threadId = typeof req.query.threadId === 'string' ? req.query.threadId.trim() : '';
      if (!threadId) { res.status(400).json({ error: 'threadId is required.' }); return; }
      const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : null;
      res.setHeader('Cache-Control', 'no-store');
      res.json(await readThreadOutline((method, params) => codexBridge.request(method, params), threadId, cursor));
    })
  );

  app.get(
    '/api/thread/around',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { threadId, turnId, itemId } = req.query;
      if (typeof threadId !== 'string' || !threadId || typeof turnId !== 'string' || !turnId ||
          typeof itemId !== 'string' || !itemId) {
        res.status(400).json({ error: 'threadId, turnId and itemId are required.' }); return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json(await readThreadHistoryAround((method, params) => codexBridge.request(method, params), threadId, turnId, itemId));
    })
  );

  app.get(
    '/api/permissions',
    requireAuth,
    asyncRoute(async (req, res) => {
      const cwd = typeof req.query.cwd === 'string' && req.query.cwd ? req.query.cwd : config.codexWorkdir;
      const profiles: PermissionProfile[] = [];
      let cursor: string | null = null;
      do {
        const result = await codexBridge.request('permissionProfile/list', { cwd, limit: 100, ...(cursor ? { cursor } : {}) }) as {
          data: PermissionProfile[]; nextCursor?: string | null;
        };
        profiles.push(...result.data.filter((profile) => profile.allowed));
        cursor = result.nextCursor ?? null;
      } while (cursor);
      const result = await codexBridge.request('config/read', { cwd, includeLayers: false }) as {
        config: PermissionSettings & { model?: unknown; model_reasoning_effort?: unknown; service_tier?: unknown };
      };
      const defaultProfile = permissionProfileId(result.config);
      const defaults = {
        model: boundedConfigString(result.config.model),
        reasoningEffort: boundedConfigString(result.config.model_reasoning_effort),
        ...(result.config.service_tier !== undefined ? { serviceTier: boundedConfigString(result.config.service_tier) } : {})
      };
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        data: profiles,
        defaultProfile: profiles.some((profile) => profile.id === defaultProfile) ? defaultProfile : null,
        defaults
      });
    })
  );

  return app;
}

function boundedConfigString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= 256 ? text : null;
}
