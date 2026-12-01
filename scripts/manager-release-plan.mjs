import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// These three immutable historical refs are the paused AU experiment, not the
// production manager line. Remote tags do not identify manager versions.
const archivedAU = new Set(['manager-v0.2.1', 'manager-v0.2.2', 'manager-v0.2.3']);
const stable = /^manager-v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export function managerBaseline(tags, current, requestedTag) {
  if (requestedTag && (!stable.test(requestedTag) || archivedAU.has(requestedTag) ||
      requestedTag !== 'manager-v' + current)) throw new Error('Tag does not match a stable manager version.');
  // git supplies merged tags in descending version order.
  return tags.find(tag => stable.test(tag) && !archivedAU.has(tag) && tag !== requestedTag);
}

export function managerReleasePlan(current, previous, changedFiles) {
  const managerChanged = changedFiles.some(name =>
    (name.startsWith('desktop/') && !name.endsWith('.test.mjs') && !name.endsWith('.md')) ||
    ['scripts/build-manager.mjs', 'vite.manager.config.ts'].includes(name));
  if (current === previous && managerChanged) {
    throw new Error('Manager files changed without a manager version increment.');
  }
  return { version: current, package: current !== previous };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const current = JSON.parse(fs.readFileSync('desktop/package.json', 'utf8')).version;
  const requested = process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : undefined;
  const previousTag = managerBaseline(git('tag', '--merged', 'HEAD', '--sort=-v:refname').split('\n'), current, requested);
  const previous = previousTag
    ? JSON.parse(git('show', `${previousTag}:desktop/package.json`)).version : null;
  const changes = previousTag ? git('diff', '--name-only', previousTag, 'HEAD').split('\n') : [];
  const plan = managerReleasePlan(current, previous, changes);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT,
    `package=${plan.package}\nversion=${plan.version}\n`, 'utf8');
  console.log(JSON.stringify({ ...plan, previousTag: previousTag ?? null }));
}
