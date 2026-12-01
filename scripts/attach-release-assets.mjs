import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { releaseRepository } from '../desktop/release-identity.mjs';
import { verifyRelease } from '../desktop/release-signature.mjs';

const versionPattern = '(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)';
export function channelForTag(tag) {
  const match = new RegExp('^(manager-)?v(' + versionPattern + ')$').exec(tag);
  if (!match) throw new Error('Not a stable component tag.');
  return { component: match[1] ? 'manager' : 'runtime', version: match[2] };
}

export function expectedFiles(component, version) {
  if (component === 'manager') return ['win-x64.exe', 'mac-arm64.dmg', 'mac-arm64.zip']
    .map(part => 'Codex-Remote-Manager-' + version + '-' + part);
  if (component !== 'runtime') throw new Error('Unknown release channel.');
  return ['win32-x64', 'darwin-arm64'].flatMap(target => ['json', 'tar.gz']
    .map(ext => 'codex-remote-runtime-' + version + '-' + target + '.' + ext));
}

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return 'sha256:' + hash.digest('hex');
}
export async function readCandidates(root, tag, expectedCommit, keys) {
  const { component, version } = channelForTag(tag);
  const expected = expectedFiles(component, version);
  const platformDir = name => name.includes('-win32-x64.') || name.includes('-win-x64.') ? 'Windows' : 'macOS';
  const dirs = ['Windows', 'macOS'];
  const top = await fs.readdir(root, { withFileTypes: true });
  if (top.length !== dirs.length || top.some(entry => !entry.isDirectory() || !dirs.includes(entry.name))) {
    throw new Error('Unexpected or incomplete cross-platform artifact set.');
  }
  for (const dir of dirs) {
    const required = expected.filter(name => platformDir(name) === dir);
    const entries = await fs.readdir(path.join(root, dir), { withFileTypes: true });
    if (entries.length !== required.length || entries.some(entry => !entry.isFile() || !required.includes(entry.name))) {
      throw new Error('Unexpected or incomplete cross-platform artifact set: ' + dir);
    }
  }
  const files = await Promise.all(expected.map(async name => {
    const file = path.join(root, platformDir(name), name), { size } = await fs.stat(file);
    if (size <= 0 || size > 512 * 1024 * 1024 || name.endsWith('.json') && size > 8 * 1024 * 1024) {
      throw new Error('Invalid release asset size: ' + name);
    }
    return { name, file, size, digest: await digest(file) };
  }));
  if (component === 'runtime') for (const [platform, arch] of [['win32', 'x64'], ['darwin', 'arm64']]) {
    const stem = 'codex-remote-runtime-' + version + '-' + platform + '-' + arch;
    const manifest = verifyRelease(JSON.parse(await fs.readFile(files.find(file => file.name === stem + '.json').file, 'utf8')), keys);
    const archive = files.find(file => file.name === stem + '.tar.gz');
    if (manifest.format !== 1 || manifest.repository !== releaseRepository || manifest.version !== version ||
        manifest.commit !== expectedCommit || manifest.platform !== platform || manifest.arch !== arch ||
        manifest.archive?.size !== archive.size || 'sha256:' + manifest.archive?.sha256 !== archive.digest) {
      throw new Error('Signed runtime does not match this tag, platform or archive.');
    }
  }
  return files;
}

export function pendingAssets(tag, files, release) {
  if (release.tagName !== tag || release.isPrerelease !== false || typeof release.isDraft !== 'boolean' ||
      !Array.isArray(release.assets)) throw new Error('Release tag or state is invalid.');
  const pending = [];
  for (const file of files) {
    const existing = release.assets.filter(asset => asset.name === file.name);
    if (!existing.length) { pending.push(file); continue; }
    if (existing.length !== 1 || existing[0].state !== 'uploaded' ||
        existing[0].size !== file.size || existing[0].digest !== file.digest) {
      throw new Error('Refusing to replace a release asset: ' + file.name);
    }
  }
  if (pending.length && !release.isDraft) throw new Error('A published release cannot receive new assets. Create a new draft version.');
  return pending;
}

export async function attachCandidates(tag, files, getRelease, upload) {
  const pending = pendingAssets(tag, files, await getRelease());
  if (!pending.length) return 0;
  // No --clobber. If transport fails after GitHub accepted the upload, a fresh
  // read can confirm it; missing files remain a draft for an explicit rerun.
  let issue;
  try { await upload(pending.map(file => file.file)); } catch (error) { issue = error; }
  if (pendingAssets(tag, files, await getRelease()).length) throw issue || new Error('Release upload is incomplete.');
  return pending.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [component, root] = process.argv.slice(2);
  const tag = process.env.GITHUB_REF_NAME;
  const channel = channelForTag(tag);
  if (channel.component !== component || process.env.GITHUB_REF_TYPE !== 'tag') throw new Error('Wrong tag for release channel.');
  const pkg = JSON.parse(await fs.readFile(component === 'manager' ? 'desktop/package.json' : 'package.json', 'utf8'));
  if (channel.version !== pkg.version) throw new Error('Tag does not match component version.');
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const head = git('rev-parse', 'HEAD');
  const refs = git('ls-remote', 'origin', 'refs/tags/' + tag, 'refs/tags/' + tag + '^{}').split(/\r?\n/);
  if ((refs.find(row => row.endsWith('^{}')) ?? refs[0]).split('\t')[0] !== head) throw new Error('Tag no longer points at this build.');
  const files = await readCandidates(path.resolve(root), tag, head);
  const gh = (...args) => execFileSync('gh', [...args, '--repo', releaseRepository], { encoding: 'utf8', maxBuffer: 1024 * 1024 });
  const count = await attachCandidates(tag, files,
    () => JSON.parse(gh('release', 'view', tag, '--json', 'tagName,isDraft,isPrerelease,assets')),
    pending => gh('release', 'upload', tag, ...pending));
  console.log('Verified all ' + files.length + ' release assets; uploaded ' + count + '.');
}
