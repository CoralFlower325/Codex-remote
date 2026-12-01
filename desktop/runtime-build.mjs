import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

// Identity from the selected payload. The server captures it once at startup;
// the installer captures it from staging before replacing any installed file.
export async function readBuildIdentity(root, entry = path.join(root, 'dist-server/server/index.js')) {
  const dir = path.join(root, 'dist-server');
  if (path.resolve(entry) !== path.resolve(dir, 'server/index.js')) throw new Error('未运行生产入口。');
  const [pkg, client, modules] = await Promise.all([
    fs.readFile(path.join(root, 'package.json'), 'utf8').then(JSON.parse),
    fs.readFile(path.join(root, 'dist/client/version.json'), 'utf8').then(JSON.parse),
    fs.readFile(path.join(dir, 'build-modules.json'), 'utf8').then(JSON.parse)
  ]);
  if (pkg.name !== 'codex-remote' || !/^\d+\.\d+\.\d+$/.test(pkg.version) ||
      client.version !== pkg.version || typeof client.buildId !== 'string' || !client.buildId || client.buildId.length > 200)
    throw new Error('前后端构建信息不一致。');
  if (!Array.isArray(modules) || modules.length > 4096 || !modules.includes('server/index.js') ||
      modules.some(name => typeof name !== 'string' || !/^(?:server|shared)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.js$/.test(name)) ||
      new Set(modules).size !== modules.length) throw new Error('无效的服务端构建清单。');
  const digest = createHash('sha256').update(JSON.stringify([pkg.version, client.buildId]));
  modules.sort();
  for (let i = 0; i < modules.length; i += 12) {
    const batch = modules.slice(i, i + 12);
    const codes = await Promise.all(batch.map(name => fs.readFile(path.join(dir, name))));
    batch.forEach((name, index) => digest.update(JSON.stringify([name,
      createHash('sha256').update(codes[index]).digest('hex')])));
  }
  const fingerprint = digest.digest('hex');
  return { version: pkg.version, fingerprint };
}

export async function verifyRunningBuild(localUrl, expected, fetcher = fetch) {
  if (!expected) return;
  const url = new URL('/health', localUrl);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') throw new Error('构建校验仅支持本机回环地址。');
  const response = await fetcher(url.href, { headers: { 'X-Remote-Build-Check': '1' },
    signal: AbortSignal.timeout(3000), redirect: 'error', cache: 'no-store' });
  const actual = response.ok && (await response.json()).build;
  if (!actual || actual.version !== expected.version || actual.fingerprint !== expected.fingerprint)
    throw new Error('当前监听端口的 Remote 与准备安装的构建不一致。');
}
