import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../..');
const archiveImage =
  'postgres:18.4@sha256:8ff36f3c66371cba71d20ceedccfc3de9669a68737607888c4ef0af93abe8e39';
const volumes = ['node-data', 'synapse-data', 'media-data'];

function run(binary: string, args: string[], env?: NodeJS.ProcessEnv) {
  const result = spawnSync(binary, args, { cwd: repo, env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return result.stdout.trim();
}

export async function verifyRestore(
  source: string,
  env: NodeJS.ProcessEnv,
  check: (baseUrl: string) => Promise<void>,
) {
  assert.ok(
    !env.DSH_S3_BUCKET && !env.DSH_COMMUNITY_MATRIX_URL,
    'restore test requires bundled Synapse and RustFS',
  );
  const project = env.COMMONS_PROJECT || 'dsh-community';
  assert.match(project, /^[a-z0-9][a-z0-9_-]*$/);
  const target = `${project}-restore-${randomUUID().slice(0, 8)}`;
  const port = env.COMMONS_RESTORE_PORT ?? '18092';
  const directory = resolve(repo, '.data/community', target);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const settings = resolve(directory, 'compose.env');
  writeFileSync(
    settings,
    readFileSync(source, 'utf8') + `\nCOMMONS_PROJECT=${target}\nCOMMONS_PORT=${port}\n`,
    { flag: 'wx', mode: 0o600 },
  );
  const original = (verb: string, ...args: string[]) =>
    run(process.execPath, ['deploy/community.mjs', verb, '--settings', source, ...args], env);
  const clone = (verb: string, ...args: string[]) =>
    run(process.execPath, ['deploy/community.mjs', verb, '--settings', settings, ...args], {
      ...env,
      COMMONS_PROJECT: target,
      COMMONS_PORT: port,
    });
  function archive(volume: string, action: 'copy' | 'restore') {
    const name = `${action === 'copy' ? project : target}_${volume}`;
    const mount = `type=volume,source=${name},target=/data${action === 'copy' ? ',readonly' : ''}`;
    const files = `type=bind,source=${directory},target=/backup${action === 'restore' ? ',readonly' : ''}`;
    run('docker', [
      'run',
      '--rm',
      '--user',
      '0',
      '--mount',
      mount,
      '--mount',
      files,
      archiveImage,
      'tar',
      action === 'copy' ? '-cf' : '-xf',
      `/backup/${volume}.tar`,
      '-C',
      '/data',
      '--numeric-owner',
      ...(action === 'copy' ? ['.'] : []),
    ]);
  }
  let created = false;
  try {
    original('stop', 'node', 'synapse', 'rustfs');
    for (const database of ['commons', 'synapse']) {
      const dump = `/tmp/${database}.dump`;
      original(
        'exec',
        '-T',
        'postgres',
        'pg_dump',
        '-U',
        'commons',
        '-d',
        database,
        '-Fc',
        '-f',
        dump,
      );
      original('cp', `postgres:${dump}`, resolve(directory, `${database}.dump`));
    }
    for (const volume of volumes) archive(volume, 'copy');

    created = true;
    clone('create', '--no-build');
    clone('up', '-d', '--no-build', '--wait', 'postgres');
    clone('run', '--rm', 'synapse-db');
    for (const database of ['commons', 'synapse']) {
      const dump = `/tmp/${database}.dump`;
      clone('cp', resolve(directory, `${database}.dump`), `postgres:${dump}`);
      clone(
        'exec',
        '-T',
        'postgres',
        'pg_restore',
        '-U',
        'commons',
        '-d',
        database,
        '--exit-on-error',
        dump,
      );
    }
    for (const volume of volumes) archive(volume, 'restore');
    clone('up', '-d', '--no-build', '--wait');
    await check(`http://localhost:${port}`);
    console.log(
      'PASS restored both PostgreSQL databases, node and Synapse keys, and RustFS objects into isolated volumes',
    );
  } finally {
    try {
      if (created) clone('down', '--volumes');
    } finally {
      original('up', '-d', '--no-build', '--wait');
    }
  }
}
