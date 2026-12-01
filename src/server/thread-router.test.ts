import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { receivedPermissions } from '../client/project-settings';
import { newThreadEffortLabel } from '../client/new-thread-defaults';
import { threadRouter } from './thread-router';

function createRouter(profilePage?: (params: unknown) => unknown) {
  const request = vi.fn(async (method: string, params: unknown) => {
    if (method === 'permissionProfile/list') {
      if (profilePage) return profilePage(params);
      return { data: [{ id: ':workspace-write', allowed: true, description: 'project files' }], nextCursor: null };
    }
    if (method === 'config/read') {
      expect(params).toMatchObject({ includeLayers: false });
      return {
        config: {
          activePermissionProfile: { id: ':workspace-write' },
          model: 'gpt-6.1-sol',
          model_reasoning_effort: 'high',
          developer_instructions: 'private'
        }
      };
    }
    throw new Error(`unexpected method ${method}`);
  });
  const router = threadRouter({
    requireAuth: (_req, _res, next) => next(),
    codexBridge: { request },
    workspaceSnapshots: { open: vi.fn(), readTimings: vi.fn() },
    pushNotifications: { watch: vi.fn() },
    localImages: { remember: vi.fn() },
    recordQuestions: vi.fn(),
    reportImageFailure: vi.fn(),
    config: { codexWorkdir: '/tmp/default' }
  });
  return { router, request };
}

const servers: ReturnType<typeof createServer>[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve()))));
});

async function invokePermissions(router: ReturnType<typeof threadRouter>, query = 'cwd=%2Ftmp%2Fproject') {
  const app = express();
  app.use(router);
  app.use(((error, _req, res, _next) => res.status(500).json({ error: String(error.message) })) as express.ErrorRequestHandler);
  const server = createServer(app);
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}/api/permissions${query ? `?${query}` : ''}`);
  return { status: response.status, body: await response.json() };
}

describe('thread permission and Desktop defaults route', () => {
  it('returns only bounded model defaults alongside permission profiles', async () => {
    const { router } = createRouter();
    const response = await invokePermissions(router);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: [{ id: ':workspace-write', allowed: true, description: 'project files' }],
      defaultProfile: ':workspace-write',
      defaults: { model: 'gpt-6.1-sol', reasoningEffort: 'high' }
    });
    expect(JSON.stringify(response.body)).not.toContain('developer_instructions');
    const view = receivedPermissions(response.body, '/tmp/project');
    expect(newThreadEffortLabel([], '', '', view.desktopModelDefaults)).toMatch(/高|high/);
  });

  it('returns no partial permissions on repeated cursors or endless distinct pages', async () => {
    for (const repeated of [true, false]) {
      let pages = 0;
      const { router, request } = createRouter(() => {
        pages++;
        return { data: [{ id: 'partial', allowed: true }], nextCursor: repeated ? 'same' : String(pages) };
      });
      const result = await invokePermissions(router);
      expect(result.status).toBe(500);
      expect(result.body.data).toBeUndefined();
      expect(pages).toBe(repeated ? 2 : 50);
      expect(request).not.toHaveBeenCalledWith('config/read', expect.anything());
    }
  });

  it('deduplicates allowed profiles and excludes any denied entry across pages', async () => {
    const { router } = createRouter(params => (params as { cursor?: string }).cursor
      ? { data: [{ id: 'allowed', allowed: true }, { id: ':workspace-write', allowed: false }] }
      : { data: [{ id: 'allowed', allowed: true }, { id: ':workspace-write', allowed: true }], nextCursor: 'last' });
    expect((await invokePermissions(router)).body).toMatchObject({
      data: [{ id: 'allowed', allowed: true }], defaultProfile: null });
  });

  it('uses the configured host workspace when cwd is absent', async () => {
    const { router, request } = createRouter();
    await invokePermissions(router, '');
    expect(request).toHaveBeenCalledWith('config/read', { cwd: '/tmp/default', includeLayers: false });
  });
});
