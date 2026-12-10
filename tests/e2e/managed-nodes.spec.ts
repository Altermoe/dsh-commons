import { mkdtemp, mkdtempDisposable, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '@dsh-commons/dsh-plugin';
import {
  generateNodeKeyPair,
  nodeRootCredentialSchema,
  nodeRootSetupCodeSchema,
  signCanonical,
  type NodeSettingsResponse,
} from '@dsh-commons/protocol';
import { expect, it } from 'vitest';
import type { ManagedNode } from '../../plugins/dsh-plugin/src/managed-nodes.ts';
import { FakeCredentialStore, FakeDsh } from '../../plugins/dsh-plugin/src/testing/fake-dsh.ts';
import { createNodeApp, testConfig } from '../../apps/node-server/src/testing/node-harness.ts';
import { ADMIN_TOKEN, startNode, type TestNode } from './helpers.ts';

const adminPath = '/api/dsh-commons/admin';
const nodesPath = adminPath + '/nodes';
const rootPath = adminPath + '/root';
const statusPath = nodesPath + '/status';
const settingsPath = adminPath + '/settings';

const targetFor = ({ id, revision }: ManagedNode) => ({ id, revision });

it('manages two nodes using their own credentials across edits and Host reloads', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-managed-nodes-'));
  const credentials = new FakeCredentialStore();
  const config = { admin: { enabled: true }, community: { enabled: false } };
  let host = new FakeDsh({ profileDir: directory, credentials });
  const nodes: TestNode[] = [];
  try {
    const first = await startNode();
    nodes.push(first);
    const issuer = await generateNodeKeyPair();
    const second = await startNode({
      DSH_IAM_ISSUER: 'https://issuer.test',
      DSH_IAM_AUDIENCE: 'node-b',
      DSH_IAM_JWKS: JSON.stringify({ keys: [issuer.publicKeyJwk] }),
    });
    nodes.push(second);
    const now = Math.floor(Date.now() / 1000);
    const issue = (scope: string) =>
      signCanonical(
        {
          iss: 'https://issuer.test',
          aud: 'node-b',
          sub: 'operator',
          scope,
          iat: now,
          exp: now + 300,
        },
        issuer.privateKeyJwk,
      );

    await apply(host.ctx, config);
    expect(await host.callJson('/api/dsh-commons/status')).toMatchObject({
      status: 200,
      body: { configured: false, admin: { enabled: true } },
    });
    const save = (body: object) => host.callJson<ManagedNode>(nodesPath, { method: 'POST', body });
    const saveSecond = (token: string) =>
      save({ name: 'Beta', endpoint: second.baseUrl, auth: 'iam', token });
    expect(await saveSecond(await issue('dsh.read'))).toMatchObject({
      status: 403,
      body: { error: { code: 'FORBIDDEN' } },
    });
    expect(await host.callJson(nodesPath)).toMatchObject({ body: { nodes: [], writable: true } });
    const a = await save({
      name: 'Alpha',
      endpoint: first.baseUrl,
      auth: 'token',
      token: ADMIN_TOKEN,
    });
    const b = await saveSecond(await issue('dsh.admin'));
    expect([a.status, b.status]).toEqual([200, 200]);
    for (const { body } of [a, b])
      expect(Object.keys(body).sort()).toEqual(['auth', 'endpoint', 'id', 'name', 'revision']);
    const targets = [targetFor(a.body), targetFor(b.body)];
    expect(await host.callJson(statusPath, { method: 'POST', body: { targets } })).toMatchObject({
      status: 200,
      body: { nodes: targets.map((target) => ({ target, administrator: true })) },
    });
    const readSettings = (node: ManagedNode) =>
      host.callJson<NodeSettingsResponse>(settingsPath, {
        method: 'POST',
        body: { action: 'read', target: targetFor(node) },
      });
    const alpha = await readSettings(a.body);
    const beta = await readSettings(b.body);
    expect(alpha.status).toBe(200);
    expect(beta.status).toBe(200);
    expect(alpha.body.nodeId).toBe(first.nodeId);
    expect(beta.body.nodeId).toBe(second.nodeId);
    const betaSettings = { ...beta.body.settings, nodeName: 'Beta operations node' };
    const updateBeta = (nodeId: string, settings = betaSettings) =>
      host.callJson(settingsPath, {
        method: 'POST',
        body: {
          action: 'write',
          target: targetFor(b.body),
          nodeId,
          revision: beta.body.revision,
          settings,
        },
      });
    expect(await updateBeta(first.nodeId)).toMatchObject({
      status: 401,
      body: { error: { code: 'AUDIENCE_MISMATCH' } },
    });
    expect(await updateBeta(second.nodeId)).toMatchObject({
      status: 200,
      body: { nodeId: second.nodeId, revision: beta.body.revision + 1, settings: betaSettings },
    });
    expect(
      await updateBeta(second.nodeId, { ...betaSettings, chatRetentionDays: 1 }),
    ).toMatchObject({
      status: 409,
      body: { error: { code: 'NODE_SETTINGS_CONFLICT' } },
    });
    expect(await readSettings(a.body)).toEqual(alpha);
    expect(await host.callJson(statusPath, { method: 'POST', body: { targets } })).toMatchObject({
      status: 200,
      body: {
        nodes: [
          { target: targets[0], administrator: true },
          { target: targets[1], administrator: true, name: betaSettings.nodeName },
        ],
      },
    });
    const operate = (node: ManagedNode, body: object) =>
      host.callJson(adminPath, {
        method: 'POST',
        body: { ...body, target: { id: node.id, revision: node.revision } },
      });
    const grant = {
      action: 'grants.create',
      subject: 'user:beta-only',
      capabilityId: 'echo.echo',
      scopes: ['echo.read'],
    };
    expect(await operate(b.body, grant)).toMatchObject({
      status: 200,
      body: { grant: { subject: 'user:beta-only' } },
    });
    expect(await operate(a.body, { action: 'grants.list' })).toEqual({
      status: 200,
      body: { grants: [] },
    });
    const edit = {
      id: b.body.id,
      revision: b.body.revision,
      name: 'Beta operations',
      endpoint: second.baseUrl,
      auth: 'iam',
    };
    const renamed = await save(edit);
    expect(renamed).toMatchObject({
      status: 200,
      body: { id: b.body.id, name: 'Beta operations' },
    });
    expect(renamed.body.revision).not.toBe(b.body.revision);
    expect(await operate(b.body, grant)).toMatchObject({
      status: 409,
      body: { error: { code: 'COMMONS_PLUGIN_SETTINGS_CONFLICT' } },
    });
    expect(await readSettings(b.body)).toMatchObject({
      status: 409,
      body: { error: { code: 'COMMONS_PLUGIN_SETTINGS_CONFLICT' } },
    });

    host.dispose();
    host = new FakeDsh({ profileDir: directory, credentials });
    await apply(host.ctx, config);
    expect(await host.callJson(nodesPath)).toEqual({
      status: 200,
      body: { nodes: [a.body, renamed.body], writable: true },
    });
    expect(await operate(renamed.body, { action: 'grants.list' })).toMatchObject({
      status: 200,
      body: { grants: [{ subject: 'user:beta-only' }] },
    });
    expect(await readSettings(renamed.body)).toMatchObject({
      status: 200,
      body: { nodeId: second.nodeId, settings: betaSettings },
    });
  } finally {
    host.dispose();
    await Promise.all(nodes.map((node) => node.close()));
    await rm(directory, { recursive: true, force: true });
  }
});

it('adds nodes without permissions and saves the first root claim in the claiming DSH profile', async () => {
  await using directory = await mkdtempDisposable(join(tmpdir(), 'dsh-root-profile-'));
  const credentials = new FakeCredentialStore();
  let owner = new FakeDsh({ profileDir: directory.path, credentials });
  const other = new FakeDsh({ profileDir: join(directory.path, 'other'), credentials: false });
  const unavailable = await startNode();
  const logs: string[] = [];
  const keyFile = join(directory.path, 'node.json');
  const node = await createNodeApp(
    testConfig({ DSH_KEY_FILE: keyFile, DSH_ROOT_ADMIN_CLAIM_ENABLED: 'true' }),
    {
      logger: {
        log: (value: unknown) => logs.push(String(value)),
        error: () => {},
        warn: () => {},
      },
    },
  );
  const config = { community: { enabled: false } };
  const save = (host: FakeDsh, endpoint: string) =>
    host.callJson<ManagedNode>(nodesPath, { method: 'POST', body: { name: 'My node', endpoint } });
  const root = (host: FakeDsh, node: ManagedNode, setupCode?: string) =>
    host.callJson(rootPath, {
      method: 'POST',
      body: {
        action: setupCode === undefined ? 'status' : 'claim',
        target: { id: node.id, revision: node.revision },
        ...(setupCode === undefined ? {} : { setupCode }),
      },
    });

  try {
    await Promise.all([apply(owner.ctx, config), apply(other.ctx, config)]);
    const { body: added, status } = await save(owner, node.baseUrl);
    expect(status).toBe(200);
    expect(added.nodeId).toBe(node.nodeId);
    expect(credentials.values.size).toBe(0);
    const { body: otherNode } = await save(other, node.baseUrl);
    const { body: unsupportedNode } = await save(owner, unavailable.baseUrl);
    expect(await root(owner, unsupportedNode)).toMatchObject({
      status: 200,
      body: { state: 'unavailable', administrator: false },
    });
    const available = { nodeId: node.nodeId, state: 'available', administrator: false };
    expect(await root(owner, added)).toEqual({ status: 200, body: available });
    const access = (
      host: FakeDsh,
      target: { id: string; revision: string } | { localEndpoint: string },
    ) => host.callJson(statusPath, { method: 'POST', body: { targets: [target] } });
    const settings = (host: FakeDsh, node: ManagedNode) =>
      host.callJson(settingsPath, {
        method: 'POST',
        body: { action: 'read', target: targetFor(node) },
      });
    expect(await access(owner, targetFor(added))).toMatchObject({
      status: 200,
      body: { nodes: [{ administrator: false }] },
    });
    expect(await settings(owner, added)).toMatchObject({
      status: 403,
      body: { error: { code: 'FORBIDDEN' } },
    });
    const setupCode = nodeRootSetupCodeSchema.parse(
      logs
        .find((log) => log.includes('领取凭证'))
        ?.split('\n')
        .at(-1),
    );
    expect(await root(other, otherNode, setupCode)).toMatchObject({
      status: 503,
      body: { error: { code: 'COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE' } },
    });
    expect(await root(owner, added)).toEqual({ status: 200, body: available });
    const claimed = { nodeId: node.nodeId, state: 'claimed', administrator: true };
    expect(await root(owner, added, setupCode)).toEqual({ status: 200, body: claimed });
    expect(await access(owner, targetFor(added))).toMatchObject({
      status: 200,
      body: { nodes: [{ administrator: true }] },
    });
    expect(await settings(owner, added)).toMatchObject({
      status: 200,
      body: { nodeId: node.nodeId },
    });
    expect(await access(other, targetFor(otherNode))).toMatchObject({
      status: 200,
      body: { nodes: [{ administrator: false }] },
    });
    expect(await root(other, otherNode)).toEqual({
      status: 200,
      body: { ...claimed, administrator: false },
    });
    expect(await root(other, otherNode, setupCode)).toMatchObject({
      status: 409,
      body: { error: { code: 'NODE_ROOT_ALREADY_CLAIMED' } },
    });
    const [credential] = [...credentials.values.values()];
    expect(nodeRootCredentialSchema.safeParse(credential).success).toBe(true);
    const registry = await readFile(join(directory.path, 'dsh-commons-managed-nodes.json'), 'utf8');
    expect(registry).not.toContain(setupCode);
    expect(registry).not.toContain(credential);

    owner.dispose();
    owner = new FakeDsh({ profileDir: directory.path, credentials });
    await apply(owner.ctx, {
      ...config,
      identity: { keyFile },
      node: { endpoint: node.baseUrl },
      admin: { enabled: true },
    });
    expect(await root(owner, added)).toEqual({ status: 200, body: claimed });
    expect(await access(owner, { localEndpoint: node.baseUrl })).toMatchObject({
      status: 200,
      body: { nodes: [{ administrator: true }] },
    });
    expect(
      await owner.callJson(rootPath, {
        method: 'POST',
        body: { action: 'status', target: { localEndpoint: node.baseUrl } },
      }),
    ).toEqual({ status: 200, body: claimed });
    expect(
      await owner.callJson(adminPath, {
        method: 'POST',
        body: { action: 'grants.list', target: { id: added.id, revision: added.revision } },
      }),
    ).toEqual({ status: 200, body: { grants: [] } });
  } finally {
    owner.dispose();
    other.dispose();
    await Promise.all([node.close(), unavailable.close()]);
  }
});
