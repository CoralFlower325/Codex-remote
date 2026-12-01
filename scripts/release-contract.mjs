import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { releaseRepository } from '../desktop/release-identity.mjs';

import { releaseLinks, syncReadme } from './sync-release-docs.mjs';
import { expectedFiles } from './attach-release-assets.mjs';

export { releaseRepository };

const readmes = ['README.md','README.zh-CN.md'];
const guides = ['docs/guide.md','docs/guide.zh-CN.md','docs/desktop-manager.md','docs/desktop-manager.zh-CN.md'];
const currentVersionDocs = [...readmes, ...guides, 'docs/maintainer-handoff.md', 'docs/update-downloads.md'];

function verifyPublishedDocs(state, check) {
  const published = state.published;
  let links;
  try { links = releaseLinks(published); } catch { check(false, 'Invalid published component manifest'); return; }
  for (const file of readmes) {
    const text = state.docs[file] ?? '';
    try { check(syncReadme(text, published) === text, file + ' published release cells are outdated'); }
    catch { check(false, file + ' missing stable release table'); }
  }
  for (const file of guides) {
    const paragraphs = (state.docs[file] ?? '').split(/\r?\n\s*\r?\n/);
    const linked = paragraphs.find(part => /\]\(update-downloads\.md\)/.test(part));
    const versions = linked?.match(/\b\d+\.\d+\.\d+\b/g) ?? [];
    // Keep translations free to change the surrounding prose. Each component
    // still needs its own version mention, even when both numbers coincide.
    const remoteAt = versions.indexOf(published.remote);
    if (remoteAt >= 0) versions.splice(remoteAt, 1);
    check(remoteAt >= 0 && versions.includes(published.manager), file + ' missing published component versions by the downloads link');
  }
  const handoff = state.docs['docs/maintainer-handoff.md'] ?? '';
  for (const url of Object.values(links)) check(handoff.includes('](' + url + ')'), 'Maintainer handoff missing current release link');
  const direct = state.docs['docs/update-downloads.md'] ?? '';
  for (const name of expectedFiles('manager', published.manager)) {
    check(direct.includes('](' + links.manager.replace('/tag/', '/download/') + '/' + name + ')'), 'Missing official manager download: ' + name);
  }
}

export function validateReleaseContract(state, expectedVersion) {
  const failures = [];
  const check = (condition, message) => { if (!condition) failures.push(message); };
  for (const [file, version] of [
    ['package-lock.json', state.remoteVersion],
    ['desktop/package-lock.json', state.managerVersion]
  ]) {
    const lock = state.locks[file];
    check(lock?.version === version, `${file} version mismatch`);
    check(lock?.packages?.['']?.version === version, `${file} root version mismatch`);
  }
  check(state.notes.includes(`version: '${state.remoteVersion}'`),
    'Release notes do not cover the source version');
  check(state.notes.includes(`管理器 ${state.managerVersion}`),
    'Release notes do not identify the manager version');
  verifyPublishedDocs(state, check);
  check(state.trustedKeyCount > 0, 'No publisher trust root');
  check(state.runtimeWorkflow.includes('secrets.RELEASE_SIGNING_KEY'),
    'Runtime publishing does not require a signing secret');
  check(state.indexCrLfTypeScript.length === 0,
    `TypeScript files must use LF in the Git index: ${state.indexCrLfTypeScript.join(', ')}`);
  if (expectedVersion) {
    const managerTag = expectedVersion.startsWith('manager-v');
    const source = managerTag ? state.managerVersion : state.remoteVersion;
    check(expectedVersion === (managerTag ? 'manager-v' : 'v') + source,
      `Release tag ${expectedVersion} does not match package version ${source}`);
  }
  return failures;
}

export async function loadReleaseContract(root = process.cwd()) {
  const read = file => fs.readFile(path.join(root, file), 'utf8');
  const json = async file => JSON.parse(await read(file));
  const remote = await json('package.json');
  const manager = await json('desktop/package.json');
  const docs = Object.fromEntries(await Promise.all(currentVersionDocs.map(async file =>
    [file, await read(file)])));
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const indexCrLfTypeScript = git(['ls-files', '--eol']).split('\n').filter(row =>
    row.startsWith('i/crlf') && /\t[^\t]+\.tsx?$/.test(row)).map(row => row.split('\t').at(-1));
  const { trustedReleaseKeys } = await import('../desktop/release-keys.mjs');
  return {
    published: await json('docs/current-releases.json'),
    remoteVersion: remote.version,
    managerVersion: manager.version,
    locks: {
      'package-lock.json': await json('package-lock.json'),
      'desktop/package-lock.json': await json('desktop/package-lock.json')
    },
    notes: await read('src/shared/release-notes.ts'),
    docs,
    trustedKeyCount: Object.keys(trustedReleaseKeys).length,
    runtimeWorkflow: await read('.github/workflows/runtime.yml'),
    indexCrLfTypeScript,
    source: git(['rev-parse', 'HEAD']),
    dirty: Boolean(git(['status', '--porcelain']))
  };
}
