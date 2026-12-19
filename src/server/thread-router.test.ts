import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { threadRouter } from './thread-router';

function createRouter() {
  const request = vi.fn(async (method: string, params: unknown) => {
    if (method === 'permissionProfile/list') {
      return { data: [{ id: ':workspace-write', allowed: true, description: 'project files' }], nextCursor: null };
    }
    if (method === 'config/read') {
      expect(params).toMatchObject({ includeLayers: false });
      return {
        config: {
          activePermissionProfile: { id: ':workspace-write' },
          model: 'gpt-6.1-sol',
          model_reasoning_effort: 'high', service_tier: 'priority',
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
      defaults: { model: 'gpt-6.1-sol', reasoningEffort: 'high', serviceTier: 'priority' }
    });
    expect(JSON.stringify(response.body)).not.toContain('developer_instructions');
  });

  it('uses the configured host workspace when cwd is absent', async () => {
    const { router, request } = createRouter();
    await invokePermissions(router, '');
    expect(request).toHaveBeenCalledWith('config/read', { cwd: '/tmp/default', includeLayers: false });
  });
});
