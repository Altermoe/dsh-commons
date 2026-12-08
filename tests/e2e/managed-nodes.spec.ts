import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '@dsh-commons/dsh-plugin';
import { generateNodeKeyPair, signCanonical } from '@dsh-commons/protocol';
import { expect, it } from 'vitest';
import type { ManagedNode } from '../../plugins/dsh-plugin/src/managed-nodes.ts';
import { FakeCredentialStore, FakeDsh } from '../../plugins/dsh-plugin/src/testing/fake-dsh.ts';
import { ADMIN_TOKEN, startNode, type TestNode } from './helpers.ts';

const adminPath = '/api/dsh-commons/admin';
const nodesPath = adminPath + '/nodes';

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
  } finally {
    host.dispose();
    await Promise.all(nodes.map((node) => node.close()));
    await rm(directory, { recursive: true, force: true });
  }
});
