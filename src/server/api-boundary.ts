import type { RequestHandler } from 'express';

// A nested GET router can reuse the guard only while its synchronous parent is
// still dispatching this exact request. Streaming, delayed callbacks and writes
// always perform their own fresh device/revocation check.
export function reuseSynchronousRead(guard: RequestHandler): RequestHandler {
  const active = new WeakSet<object>();
  return (req, res, next) => {
    if (req.method !== 'GET') { guard(req, res, next); return; }
    if (active.has(req)) { next(); return; }
    guard(req, res, error => {
      if (error) { next(error); return; }
      active.add(req);
      try { next(); } finally { active.delete(req); }
    });
  };
}

const publicReads = new Set(['/auth/status', '/bootstrap']);
const publicWrites = new Set(['/auth/setup', '/auth/login', '/auth/logout']);

/** All new API routes are private unless explicitly admitted here. */
export function apiBoundary(authenticate: RequestHandler): RequestHandler {
  return (req, res, next) => {
    if (req.method === 'GET' && publicReads.has(req.path) ||
        req.method === 'POST' && publicWrites.has(req.path) ||
        req.method === 'GET' && /^\/file-preview\/render\/[^/]+\/.+/.test(req.path)) {
      next(); return;
    }
    authenticate(req, res, next);
  };
}
