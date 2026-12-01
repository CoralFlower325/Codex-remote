import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseRepository } from '../desktop/release-identity.mjs';

export const releaseLinks = published => {
  if (!published || ['remote','manager'].some(key => !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(published[key]))) {
    throw new Error('Invalid published component versions.');
  }
  const base = 'https://github.com/' + releaseRepository + '/releases/tag/';
  return { remote: base + 'v' + published.remote, manager: base + 'manager-v' + published.manager };
};

// Only the two stable release cells are generated. Keep editorial labels,
// installation limitations and all historical release links outside them.
export function syncReadme(text, published) {
  const links = releaseLinks(published);
  const hits = new Set();
  const updated = text.replace(/^\|[^\r\n]*/gm, row => {
    const cells = row.split('|');
    if (!cells[2]) return row;
    const match = /^\s*\[([^\]\r\n]+)\]\((https:\/\/[^ )]+\/releases\/tag\/(manager-)?v\d+\.\d+\.\d+)\)\s*$/.exec(cells[2]);
    if (!match) return row;
    const key = match[3] ? 'manager' : 'remote';
    if (hits.has(key)) throw new Error('Duplicate stable release cell.');
    hits.add(key);
    if (!/\*\*\d+\.\d+\.\d+\*\*/.test(match[1])) throw new Error('Missing visible release version.');
    const label = match[1].replace(/\*\*\d+\.\d+\.\d+\*\*/, '**' + published[key] + '**');
    cells[2] = ' [' + label + '](' + links[key] + ') ';
    return cells.join('|');
  });
  if (hits.size !== 2) throw new Error('Missing component release cell.');
  return updated;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const published = JSON.parse(await fs.readFile('docs/current-releases.json', 'utf8'));
  for (const file of ['README.md', 'README.zh-CN.md']) {
    const before = await fs.readFile(file, 'utf8'), after = syncReadme(before, published);
    if (after !== before) {
      if (!process.argv.includes('--write')) throw new Error(file + ' has outdated release cells.');
      await fs.writeFile(file, after, 'utf8');
    }
  }
}
