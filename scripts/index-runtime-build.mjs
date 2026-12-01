import fs from 'node:fs/promises';
import path from 'node:path';

// Installations retain old build files for open clients and rollback. List the
// modules in this payload explicitly so unrelated leftovers cannot change its ID.
const root = path.resolve('dist-server');
const files = [];
async function walk(relative) {
  for (const entry of await fs.readdir(path.join(root, relative), { withFileTypes: true })) {
    const name = relative + '/' + entry.name;
    if (entry.isDirectory()) await walk(name);
    else if (entry.isFile() && name.endsWith('.js')) files.push(name);
  }
}
await Promise.all(['server', 'shared'].map(walk));
if (!files.includes('server/index.js')) throw new Error('Missing compiled server entry.');
await fs.writeFile(path.join(root, 'build-modules.json'), JSON.stringify(files.sort()), 'utf8');
