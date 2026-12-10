import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  NODE_SERVER_FEATURES,
  nodeDescriptorSchema,
  serverVersionAtLeast,
} from '@dsh-commons/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config/env.ts';
import { IdentityService } from './identity.service.ts';

let directory = '';

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dsh-identity-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function configFor(keyFile: string, extra: Record<string, string> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    DSH_DB_DRIVER: 'pglite',
    DSH_ADMIN_TOKEN: 'test-admin-token',
    DSH_KEY_FILE: keyFile,
    ...extra,
  });
}

describe('IdentityService', () => {
  it('generates and persists a node key on first start', async () => {
    const keyFile = join(directory, 'node-key.json');
    const service = new IdentityService(configFor(keyFile));
    await service.onModuleInit();

    expect(service.nodeId).toMatch(/^dsh:[A-Za-z0-9_-]{43}$/);
    const stored = JSON.parse(await readFile(keyFile, 'utf8')) as {
      nodeId: string;
      privateKeyJwk: { d: string };
    };
    expect(stored.nodeId).toBe(service.nodeId);
    expect(stored.privateKeyJwk.d).toBeTypeOf('string');

    if (process.platform !== 'win32') {
      const mode = (await stat(keyFile)).mode & 0o777;
      expect(mode).toBe(0o600);
    }
  });

  it('reloads the same identity on restart', async () => {
    const keyFile = join(directory, 'node-key.json');
    const first = new IdentityService(configFor(keyFile));
    await first.onModuleInit();
    const second = new IdentityService(configFor(keyFile));
    await second.onModuleInit();

    expect(second.nodeId).toBe(first.nodeId);
    expect(second.publicKeyJwk).toEqual(first.publicKeyJwk);
  });

  it('accepts an inline private JWK without touching the disk', async () => {
    const seedSource = new IdentityService(configFor(join(directory, 'a.json')));
    await seedSource.onModuleInit();
    const jwk = JSON.stringify(seedSource.privateKeyJwk);

    const service = new IdentityService(
      configFor(join(directory, 'unused.json'), { DSH_PRIVATE_KEY_JWK: jwk }),
    );
    await service.onModuleInit();
    expect(service.nodeId).toBe(seedSource.nodeId);
  });

  it('rejects a key file whose stored nodeId does not match the key', async () => {
    const keyFile = join(directory, 'node-key.json');
    const service = new IdentityService(configFor(keyFile));
    await service.onModuleInit();

    const stored = JSON.parse(await readFile(keyFile, 'utf8')) as Record<string, unknown>;
    stored['nodeId'] = `dsh:${'z'.repeat(43)}`;
    await writeFile(keyFile, JSON.stringify(stored), 'utf8');

    const tampered = new IdentityService(configFor(keyFile));
    await expect(tampered.onModuleInit()).rejects.toThrow(/inconsistent/);
  });

  it('describes itself for /.well-known', async () => {
    const service = new IdentityService(configFor(join(directory, 'node-key.json')));
    await service.onModuleInit();
    const descriptor = service.descriptor('https://node-a.example.org/');

    expect(descriptor.nodeId).toBe(service.nodeId);
    expect(descriptor.endpoints.invocations).toBe('https://node-a.example.org/v1/invocations');
    expect(descriptor.endpoints.wellKnown).toBe(
      'https://node-a.example.org/.well-known/dsh-commons',
    );
    expect(descriptor.publicKey).toEqual(service.publicKeyJwk);

    const parsed = nodeDescriptorSchema.parse(descriptor);
    expect(parsed.server?.features).toEqual(['node.root-admin', 'node.settings']);
    for (const minimum of Object.values(NODE_SERVER_FEATURES)) {
      expect(serverVersionAtLeast(parsed.server?.version ?? '', minimum)).toBe(true);
    }
  });
});
