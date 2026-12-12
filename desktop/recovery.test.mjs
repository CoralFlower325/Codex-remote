import { expect, it } from 'vitest';
import { createWatchdog, faults, routeFor } from './recovery.mjs';
import { mergePublicEntries, projectPublicEntries } from './controller.mjs';

const good = { configured: true, state: 'reachable', reachable: true };
const [down] = projectPublicEntries({ publicUrls: ['https://backup.example.test'] },
  [{ reachable: false, failure: 'http', httpStatus: 502 }]);
const local = { root: 'fixture', service: { running: true, enabled: true }, backend: { ready: true },
  state: 'healthy', desktop: true, passwordConfigured: true,
  sshTunnel: { managed: true, enabled: true, ready: true }, tunnel: { managed: true, ready: true } };

it('reports the Mac backup outage even when the primary is reachable, without adopting an external tunnel', () => {
  const status = mergePublicEntries({ ...local, tunnel: { managed: false }, sshTunnel: { managed: false } }, [good, down]);
  expect(status.state).toBe('degraded');
  expect(status.diagnostics.join(' ')).toContain('502');
  expect(routeFor(status, 1)).toBeNull();
  expect(faults(status)).toEqual([]);
  expect(mergePublicEntries({ ...local, state: 'conflict' }, [down]).state).toBe('conflict');
});

it('keeps gateway failures scoped to independent routes and ignores uncertain network errors', () => {
  expect(faults(mergePublicEntries(local, [down, good]))).toEqual([{ target: 'SshTunnel', reason: 'gateway' }]);
  expect(faults(mergePublicEntries(local, [good, down]))).toEqual([{ target: 'Tunnel', reason: 'gateway' }]);
  expect(faults(mergePublicEntries(local, [good, down, good]))).toEqual([]);
  expect(faults(mergePublicEntries(local, [{ ...down, state: 'unknown', httpStatus: null }, good]))).toEqual([]);
  const [entry] = projectPublicEntries({ publicUrls: ['https://example.test'] }, [{ reachable: true,
    body: { ok: true, codex: 'ready', transport: 'desktop', sessionReady: false } }]);
  expect(entry).toMatchObject({ state: 'not-ready', reachable: false });
});

it('waits for consecutive failures, cools down and never revives a disabled service', () => {
  const watch = createWatchdog();
  const broken = { ...local, backend: { ready: false } };
  expect(watch.observe(broken, 0)).toEqual([]);
  expect(watch.observe(local, 5000)).toEqual([]);
  expect(watch.observe(broken, 10000)).toEqual([]);
  expect(watch.observe(broken, 15000)).toEqual(['Server']);
  expect(watch.observe(broken, 20000)).toEqual([]);
  expect(watch.observe(broken, 25000)).toEqual([]);
  expect(watch.observe({ ...broken, service: { enabled: false } }, 60000)).toEqual([]);
  expect(watch.observe({ ...broken, root: 'another root' }, 70000)).toEqual([]);
});
