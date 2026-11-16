import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Loads the nearest `.env` file from `startDir` upwards into `process.env`.
 * Variables already present in the environment win, matching Node's
 * `--env-file` semantics. Missing files are ignored.
 */
export function loadDotEnvFile(startDir: string = process.cwd()): void {
  let dir = startDir;
  for (;;) {
    const file = join(dir, '.env');
    if (existsSync(file)) {
      process.loadEnvFile(file);
      return;
    }
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}
