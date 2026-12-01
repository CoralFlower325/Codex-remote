import http from 'node:http';
import express from 'express';
import { expect, it } from 'vitest';
import { apiBoundary, reuseSynchronousRead } from './api-boundary.js';

it('shares only synchronous nested GET guards, checking fresh after yielding and on writes', async () => {
  const seen: string[] = [];
  const app = express();
  const auth = reuseSynchronousRead((req, res, next) => {
    seen.push(req.method);
    if (seen.length === 1 || req.method === 'POST') next(); else res.sendStatus(401);
  });
  app.use(auth);
  app.get('/', auth, async (req, res, next) => { await Promise.resolve(); auth(req, res, next); });
  app.post('/', auth, (_req, res) => { res.sendStatus(200); });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
  try {
    expect((await fetch(url)).status).toBe(401);
    expect(seen).toEqual(['GET', 'GET']);
    expect((await fetch(url, { method: 'POST' })).status).toBe(200);
    expect(seen.slice(2)).toEqual(['POST', 'POST']);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

it('protects newly assembled private routes by default and keeps public exceptions exact', async () => {
  const app = express();
  app.use('/api', apiBoundary((req, res, next) => {
    if (req.get('cookie') === 'synthetic=valid') next();
    else res.sendStatus(401);
  }));
  app.use((_req, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const request = (pathname: string, cookie?: string) => new Promise<number>((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: (server.address() as import('node:net').AddressInfo).port,
      path: pathname, headers: cookie ? { cookie } : {} }, response => {
      response.resume(); response.once('end', () => resolve(response.statusCode!));
    }).on('error', reject);
  });
  try {
    for (const route of ['/api/thread/open', '/api/local-image', '/api/attachments',
      '/api/future-sensitive-route', '/api/auth/status/extra', '/api/file-preview/render']) {
      expect(await request(route)).toBe(401);
      expect(await request(route, 'synthetic=valid')).toBe(200);
    }
    expect(await request('/api/auth/status')).toBe(200);
    expect(await request('/api/bootstrap')).toBe(200);
    expect(await request('/api/file-preview/render/synthetic/style.css')).toBe(200);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
