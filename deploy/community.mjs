#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

const repo = resolve(import.meta.dirname, '..');
const random = (bytes = 32) => randomBytes(bytes).toString('hex');

function initialize(file) {
  const port = Number(process.env.COMMONS_PORT ?? 18090);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('COMMONS_PORT must be between 1 and 65535');
  const values = {
    COMMONS_PROJECT: 'dsh-community',
    COMMONS_PORT: port,
    DSH_PUBLIC_BASE_URL: `http://localhost:${port}`,
    COMMONS_DB_PASSWORD: random(),
    DSH_ADMIN_TOKEN: random(),
    DSH_COMMUNITY_MATRIX_AS_TOKEN: random(),
    DSH_COMMUNITY_MATRIX_HS_TOKEN: random(),
    COMMONS_SYNAPSE_DB_PASSWORD: random(),
    COMMONS_SYNAPSE_MACAROON_SECRET: random(),
    COMMONS_SYNAPSE_FORM_SECRET: random(),
    COMMONS_RUSTFS_ACCESS_KEY: `dsh${random(12)}`,
    COMMONS_RUSTFS_SECRET_KEY: random(),
  };
  mkdirSync(dirname(file), { recursive: true });
  try {
    writeFileSync(
      file,
      Object.entries(values)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(''),
      { flag: 'wx', mode: 0o600 },
    );
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  console.log(`Deployment settings: ${file}`);
}

function registration(env) {
  const {
    COMMONS_AS_URL: url,
    DSH_COMMUNITY_MATRIX_SERVER: server,
    DSH_COMMUNITY_MATRIX_AS_TOKEN: as,
    DSH_COMMUNITY_MATRIX_HS_TOKEN: hs,
  } = env;
  const namespace = env.DSH_COMMUNITY_MATRIX_NAMESPACE || 'dsh';
  if (!url || !server || !as || !hs)
    throw new Error('set COMMONS_AS_URL, Matrix server_name and both AS tokens');
  if (!/^[a-z][a-z0-9_]{1,31}$/.test(namespace)) throw new Error('invalid Matrix namespace');
  const domain = server.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    id: `${namespace}-commons`,
    url,
    as_token: as,
    hs_token: hs,
    sender_localpart: `${namespace}_bot`,
    rate_limited: false,
    namespaces: {
      users: [{ exclusive: true, regex: `^@${namespace}_(?:bot|[uc]_[0-9a-f]{32}):${domain}$` }],
      aliases: [{ exclusive: true, regex: `^#${namespace}_r_[0-9a-f]{32}:${domain}$` }],
      rooms: [],
    },
  };
}

function main() {
  const [verb, ...args] = process.argv.slice(2);
  const option = args.indexOf('--settings');
  const path = option === -1 ? process.env.COMMONS_ENV_FILE : args.splice(option, 2)[1];
  if (option !== -1 && !path) throw new Error('--settings requires a path');
  const file = path ? resolve(path) : join(repo, '.data/community/compose.env');
  if (verb === 'init') {
    initialize(file);
    return;
  }
  if (!verb)
    throw new Error(
      'usage: node deploy/community.mjs init|up|down|config|logs|exec|matrix-registration',
    );

  const env = {
    ...parseEnv(readFileSync(file, 'utf8')),
    ...process.env,
    COMPOSE_DISABLE_ENV_FILE: '1',
  };
  if (verb === 'matrix-registration') {
    if (args.length !== 1)
      throw new Error('supply the output path for the private AS registration');
    writeFileSync(resolve(args[0]), `${JSON.stringify(registration(env), null, 2)}\n`, {
      flag: 'wx',
      mode: 0o600,
    });
    return;
  }
  const compose = [
    'compose',
    '--project-name',
    env.COMMONS_PROJECT || 'dsh-community',
    '-f',
    join(import.meta.dirname, 'community.compose.yml'),
  ];
  const enabled = !['false', '0', 'no', 'off', 'disabled', 'n'].includes(
    (env.DSH_COMMUNITY_ENABLED ?? '').toLowerCase(),
  );
  if (enabled && !env.DSH_COMMUNITY_MATRIX_URL) {
    compose.push('-f', join(import.meta.dirname, 'community.synapse.yml'));
  }
  if (enabled && !env.DSH_S3_BUCKET) {
    if (
      env.DSH_S3_ENDPOINT ||
      env.DSH_S3_ACCESS_KEY_ID ||
      env.DSH_S3_SECRET_ACCESS_KEY ||
      env.DSH_S3_SESSION_TOKEN
    ) {
      throw new Error(
        'set DSH_S3_BUCKET for external storage or remove the partial S3 configuration',
      );
    }
    Object.assign(env, {
      DSH_S3_BUCKET: 'dsh-commons-media',
      DSH_S3_ENDPOINT: 'http://rustfs:9000',
      DSH_S3_ACCESS_KEY_ID: env.COMMONS_RUSTFS_ACCESS_KEY,
      DSH_S3_SECRET_ACCESS_KEY: env.COMMONS_RUSTFS_SECRET_KEY,
      DSH_S3_REGION: 'us-east-1',
      DSH_S3_FORCE_PATH_STYLE: 'true',
    });
    compose.push('-f', join(import.meta.dirname, 'community.rustfs.yml'));
  }
  const extra = verb === 'up' && args.length === 0 ? ['-d', '--build', '--wait'] : args;
  const result = spawnSync('docker', [...compose, verb, ...extra], {
    stdio: 'inherit',
    cwd: repo,
    env,
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
