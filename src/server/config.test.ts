import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { codexBinaryCandidates } from './config.js';

describe('Codex binary discovery across platforms', () => {
  it('prefers the macOS Codex app over the older ChatGPT bundle', () => {
    const candidates = codexBinaryCandidates('darwin');
    expect(candidates[0]).toBe('/Applications/Codex.app/Contents/Resources/codex');
    expect(candidates).toContain('/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex');
  });

  it('finds user-local macOS apps and leaves PATH as the final fallback', () => {
    const candidates = codexBinaryCandidates('darwin');
    expect(candidates).toContain(path.join(os.homedir(), 'Applications/Codex.app/Contents/Resources/codex'));
    expect(candidates).toContain(path.join(os.homedir(), '.codex/packages/standalone/current/codex'));
    expect(candidates.at(-1)).toBe('codex');
  });

  it('keeps Windows discovery on executable paths', () => {
    const candidates = codexBinaryCandidates('win32');
    expect(candidates.length).toBeGreaterThan(1);
    expect(candidates.every((candidate) => candidate.endsWith('codex.exe'))).toBe(true);
    expect(candidates.at(-1)).toBe('codex.exe');
  });
});

describe('browser session defaults', () => {
  const originalDays = process.env.SESSION_DAYS;
  const originalIdleHours = process.env.SESSION_IDLE_HOURS;

  afterEach(() => {
    if (originalDays === undefined) delete process.env.SESSION_DAYS;
    else process.env.SESSION_DAYS = originalDays;
    if (originalIdleHours === undefined) delete process.env.SESSION_IDLE_HOURS;
    else process.env.SESSION_IDLE_HOURS = originalIdleHours;
    vi.resetModules();
  });

  async function sessionPolicy(days?: string, idleHours?: string) {
    if (days === undefined) delete process.env.SESSION_DAYS;
    else process.env.SESSION_DAYS = days;
    if (idleHours === undefined) delete process.env.SESSION_IDLE_HOURS;
    else process.env.SESSION_IDLE_HOURS = idleHours;
    vi.resetModules();
    const { config } = await import('./config.js');
    return { sessionDays: config.sessionDays, sessionIdleHours: config.sessionIdleHours };
  }

  it('requires a password again after 15 days by default', async () => {
    await expect(sessionPolicy()).resolves.toEqual({ sessionDays: 15, sessionIdleHours: 360 });
  });

  it('preserves explicit overrides and keeps both limits bounded', async () => {
    await expect(sessionPolicy('20', '480')).resolves.toEqual({ sessionDays: 20, sessionIdleHours: 480 });
    await expect(sessionPolicy('90', '2000')).resolves.toEqual({ sessionDays: 30, sessionIdleHours: 720 });
    await expect(sessionPolicy('0', '0')).resolves.toEqual({ sessionDays: 15, sessionIdleHours: 360 });
  });
});
