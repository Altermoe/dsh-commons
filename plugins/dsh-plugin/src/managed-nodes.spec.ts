import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DshError } from '@dsh-commons/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ManagedNodes,
  managedNodeWriteSchema,
  type ManagedNodeConnection,
} from './managed-nodes.js';
import { FakeCredentialStore } from './testing/fake-dsh.js';

const first = {
  name: 'Build',
  endpoint: 'https://a.example',
  auth: 'token',
  token: 'credential-A',
} as const;
const second = {
  name: 'Tools',
  endpoint: 'https://b.example',
  auth: 'iam',
  token: 'credential-B',
} as const;
const verify = async (_connection: ManagedNodeConnection) => {};

describe('managed node storage', () => {
  let dir: string;
  let store: FakeCredentialStore;
  let registry: ManagedNodes;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'dsh-managed-nodes-'));
    store = new FakeCredentialStore();
    registry = new ManagedNodes({ dir }, () => store);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('restores independent nodes and credentials across plugin instances without copying secrets to the profile file', async () => {
    const reloaded = new ManagedNodes({ dir }, () => store);
    const [a, b] = await Promise.all([registry.save(first, verify), reloaded.save(second, verify)]);
    expect(await reloaded.list()).toEqual({ nodes: [a, b], writable: true });
    expect(a).not.toHaveProperty('token');
    expect(await registry.connection(a.id, a.revision)).toEqual(first);
    expect(await reloaded.connection(b.id, b.revision)).toEqual(second);
    const filename = 'dsh-commons-managed-nodes.json';
    const raw = await readFile(join(dir, filename), 'utf8');
    expect(raw).not.toContain(first.token);
    expect(raw).not.toContain(second.token);
    const otherDir = join(dir, 'other-profile');
    await mkdir(otherDir);
    await copyFile(join(dir, filename), join(otherDir, filename));
    await expect(
      new ManagedNodes({ dir: otherDir }, () => store).connection(a.id, a.revision),
    ).rejects.toMatchObject({ code: 'COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE' });
  });

  it('requires explicit credentials for a different destination or auth method and verifies them before committing', async () => {
    const a = await registry.save(first, verify);
    const probe = vi.fn(async (target: ManagedNodeConnection) => {
      if (target.token !== second.token)
        throw new DshError('UNAUTHENTICATED', 'Request a valid token.');
    });
    for (const change of [{ endpoint: second.endpoint }, { auth: second.auth }]) {
      await expect(registry.save({ ...a, ...change }, probe)).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
    }
    expect(probe).not.toHaveBeenCalled();
    await expect(
      registry.save({ ...a, ...second, token: 'rejected' }, probe),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(await registry.connection(a.id, a.revision)).toEqual(first);
    expect([...store.values.values()]).toEqual([first.token]);
    const edited = await registry.save({ ...a, ...second }, probe);
    expect(edited.id).toBe(a.id);
    expect(edited.revision).not.toBe(a.revision);
    expect(await registry.connection(edited.id, edited.revision)).toEqual(second);
    expect([...store.values.values()]).toEqual([second.token]);
    await expect(registry.connection(a.id, a.revision)).rejects.toMatchObject({
      code: 'COMMONS_PLUGIN_SETTINGS_CONFLICT',
    });
  });

  it('rejects duplicate destinations and stale edits, while retaining credentials on rename', async () => {
    const a = await registry.save({ ...first, endpoint: 'https://A.example:443/' }, verify);
    expect(a.endpoint).toBe(first.endpoint);
    await expect(registry.save(first, verify)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    const next = await registry.save({ ...a, name: 'New name' }, verify);
    await expect(registry.save({ ...a, name: 'Old tab' }, verify)).rejects.toMatchObject({
      code: 'COMMONS_PLUGIN_SETTINGS_CONFLICT',
    });
    expect(await registry.connection(a.id, next.revision)).toEqual({ ...first, name: 'New name' });
  });

  it('removes the staged credential if committing the profile fails', async () => {
    const registryAtBlockedPath = new ManagedNodes({ dir: join(dir, 'profile') }, () => store);
    await expect(
      registryAtBlockedPath.save(first, async () => {
        await writeFile(join(dir, 'profile'), 'not a directory');
      }),
    ).rejects.toMatchObject({ code: 'COMMONS_PLUGIN_SETTINGS_UNAVAILABLE' });
    expect(store.values.size).toBe(0);
  });

  it('requires writable profile and credential storage and a credential for new nodes', async () => {
    for (const noStorage of [
      new ManagedNodes({}, () => store),
      new ManagedNodes({ dir }, () => undefined),
    ]) {
      expect(await noStorage.list()).toEqual({ nodes: [], writable: false });
      await expect(noStorage.save(first, verify)).rejects.toThrow();
    }
    await expect(registry.save({ ...first, token: undefined }, verify)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    for (const endpoint of [
      'file:///tmp',
      'https://user:secret@example.test',
      'https://example.test/path?',
      'https://example.test/#',
    ]) {
      expect(managedNodeWriteSchema.safeParse({ ...first, endpoint }).success).toBe(false);
    }
    expect(managedNodeWriteSchema.safeParse({ ...first, auth: 'unsupported' }).success).toBe(false);
  });
});
