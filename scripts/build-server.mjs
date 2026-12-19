import { cpSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'dist-server');
mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: [join(root, 'server', 'index.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: join(outDir, 'index.js'),
  external: ['express', 'cors', 'pg'],
  logLevel: 'info',
});

cpSync(join(root, 'server', 'schema.sql'), join(outDir, 'schema.sql'));
console.log('Server bundle written to dist-server/');
