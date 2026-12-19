import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** App root: APP_ROOT, else cwd (Docker/host), else package folder above server/. */
export function projectRoot(): string {
  if (process.env.APP_ROOT) return process.env.APP_ROOT;
  const cwd = process.cwd();
  if (existsSync(join(cwd, 'package.json'))) return cwd;
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, '..');
}

export function webDistDir(): string {
  return join(projectRoot(), 'dist');
}

export function dataFilePath(): string {
  const dir = process.env.DATA_DIR || join(projectRoot(), 'server', 'data');
  mkdirSync(dir, { recursive: true });
  return join(dir, 'bms.json');
}

export function schemaPath(): string {
  const bundled = join(dirname(fileURLToPath(import.meta.url)), 'schema.sql');
  if (existsSync(bundled)) return bundled;
  return join(projectRoot(), 'server', 'schema.sql');
}
