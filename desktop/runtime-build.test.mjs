import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { readBuildIdentity, verifyRunningBuild } from './runtime-build.mjs';

it('rejects an otherwise healthy old process after files on disk have changed', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'remote-build-'));
  try {
    await fs.mkdir(path.join(root, 'dist/client'), { recursive: true });
    await fs.mkdir(path.join(root, 'dist-server/server'), { recursive: true });
    await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'codex-remote', version: '0.3.3' }));
    await fs.writeFile(path.join(root, 'dist/client/version.json'), JSON.stringify({ version: '0.3.3', buildId: 'assets/shell.js' }));
    const entry = path.join(root, 'dist-server/server/index.js');
    await fs.writeFile(path.join(root, 'dist-server/build-modules.json'), JSON.stringify(['server/index.js', 'server/queue.js']));
    await fs.writeFile(entry, 'unchanged backend entry');
    const child = path.join(root, 'dist-server/server/queue.js');
    await fs.writeFile(child, 'old behavior');
    const old = await readBuildIdentity(root);
    await fs.writeFile(path.join(root, 'dist-server/server/retired.js'), 'left behind by a previous install');
    expect(await readBuildIdentity(root)).toEqual(old);
    await fs.writeFile(child, 'new behavior');
    const target = await readBuildIdentity(root);
    const reply = build => async () => Response.json({ ok: true, build });
    const local = 'http://127.0.0.1:4545';
    await expect(verifyRunningBuild(local, target, reply(old))).rejects.toThrow('不一致');
    await expect(verifyRunningBuild(local, target, reply(null))).rejects.toThrow('不一致');
    await expect(verifyRunningBuild(local, target, reply(target))).resolves.toBeUndefined();
    await expect(verifyRunningBuild('https://example.test', target, reply(target))).rejects.toThrow('回环');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
