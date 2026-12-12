import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';

await build({
  entryPoints: ['src/desktop-relay/automations.ts', 'src/desktop-relay/app-server.ts'],
  outdir: 'dist/desktop-relay',
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  legalComments: 'inline',
  banner: { js: `/*\n${await readFile('node_modules/capnweb/LICENSE.txt', 'utf8')}\n*/` },
  minify: true
});
