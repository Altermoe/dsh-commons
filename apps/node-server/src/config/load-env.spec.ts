import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadDotEnvFile } from './load-env.ts';

const VAR_FROM_FILE = 'DSH_TEST_LOAD_ENV_FROM_FILE';
const VAR_FROM_PROCESS = 'DSH_TEST_LOAD_ENV_FROM_PROCESS';

describe('loadDotEnvFile', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env[VAR_FROM_FILE];
    delete process.env[VAR_FROM_PROCESS];
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('loads the nearest .env from an ancestor without overriding existing variables', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-env-'));
    tempDirs.push(root);
    writeFileSync(join(root, '.env'), `${VAR_FROM_FILE}=file\n${VAR_FROM_PROCESS}=file\n`);
    const nested = join(root, 'a', 'b');
    mkdirSync(nested, { recursive: true });
    process.env[VAR_FROM_PROCESS] = 'process';

    loadDotEnvFile(nested);

    expect(process.env[VAR_FROM_FILE]).toBe('file');
    expect(process.env[VAR_FROM_PROCESS]).toBe('process');
  });
});
