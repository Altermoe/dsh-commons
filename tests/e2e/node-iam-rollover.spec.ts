import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '@dsh-commons/dsh-plugin';
import { generateNodeKeyPair, signCanonical } from '@dsh-commons/protocol';
import { expect, it } from 'vitest';
import { AuditService } from '../../apps/node-server/src/audit/audit.service.ts';
import { FakeDsh } from '../../plugins/dsh-plugin/src/testing/fake-dsh.ts';
import {
  adminJson,
  clientFor,
  createGrant,
  manifestFor,
  publishCapability,
  registerPeer,
  startNode,
  type TestNode,
} from './helpers.ts';

const issuer = 'https://iam.example.test';
const audience = 'commons:operations';

it('authenticates short-lived IAM operators and scopes subjects to their own grants and audit', async () => {
  const identity = await generateNodeKeyPair();
  const node = await startNode({
    DSH_IAM_ISSUER: issuer,
    DSH_IAM_AUDIENCE: audience,
    DSH_IAM_JWKS: JSON.stringify({ keys: [identity.publicKeyJwk] }),
  });
  try {
    async function token(
      sub: string,
      scope: string,
      options: { aud?: string; age?: number; duration?: number } = {},
    ) {
      const now = Math.floor(Date.now() / 1_000);
      const iat = now - (options.age ?? 0);
      return signCanonical(
        {
          iss: issuer,
          sub,
          scope,
          aud: options.aud ?? audience,
          iat,
          exp: iat + (options.duration ?? 90),
        },
        identity.privateKeyJwk,
      );
    }
    const admin = await token('on-call', 'dsh.admin');
    const alice = await token('alice', 'dsh.read');
    const bob = await token('bob', 'dsh.read');
    const call = (path: string, token: string, body?: object) =>
      fetch(node.baseUrl + path, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
    const deniedDefault = await fetch(node.baseUrl + '/v1/grants', {
      headers: { 'x-dsh-admin-token': 'test-admin-token' },
    });
    expect(deniedDefault.status).toBe(401);
    expect((await call('/v1/grants', alice)).status).toBe(403);
    expect(
      (await call('/v1/grants', await token('operator', 'dsh.admin', { aud: 'wrong' }))).status,
    ).toBe(401);
    expect(
      (await call('/v1/grants', await token('operator', 'dsh.admin', { age: 300 }))).status,
    ).toBe(401);
    expect(
      (await call('/v1/grants', await token('operator', 'dsh.admin', { duration: 901 }))).status,
    ).toBe(401);
    const directory = await mkdtemp(join(tmpdir(), 'dsh-peer-check-'));
    const host = new FakeDsh({ profileDir: directory });
    try {
      const keyFile = join(directory, 'node-key.json');
      await writeFile(keyFile, JSON.stringify(node.identity), { mode: 0o600 });
      await apply(host.ctx, {
        identity: { keyFile },
        node: { endpoint: node.baseUrl },
        admin: { enabled: true, auth: 'iam', tokenKey: 'COMMONS_GUIDE_TEST_IAM' },
      });
      const list = () =>
        host.callJson('/api/dsh-commons/admin', { method: 'POST', body: { action: 'peers.list' } });
      const save = (body: object) =>
        host.callJson('/api/dsh-commons/secrets', { method: 'POST', body });
      expect(await list()).toMatchObject({
        status: 403,
        body: { error: { code: 'COMMONS_PLUGIN_ADMIN_DISABLED' } },
      });
      expect((await save({ value: 'incorrect-token' })).status).toBe(200);
      expect(await list()).toMatchObject({
        status: 401,
        body: { error: { code: 'UNAUTHENTICATED' } },
      });
      expect(
        (await save({ value: await token('on-call', 'dsh.admin', { age: 200, duration: 90 }) }))
          .status,
      ).toBe(200);
      expect(await list()).toMatchObject({
        status: 401,
        body: { error: { code: 'UNAUTHENTICATED' } },
      });
      expect((await save({ value: admin })).status).toBe(200);
      expect(await list()).toEqual({ status: 200, body: { peers: [] } });
      expect((await save({ clear: true })).status).toBe(200);
      expect((await list()).status).toBe(403);
    } finally {
      host.dispose();
      await rm(directory, { recursive: true, force: true });
    }
    for (const subject of ['user:alice', 'user:bob']) {
      expect(
        (
          await call('/v1/grants', admin, {
            subject,
            capabilityId: 'echo.echo',
            scopes: ['echo.read'],
          })
        ).status,
      ).toBe(201);
      await node.app.get(AuditService).record({
        requestId: subject,
        subject,
        scopes: [],
        requestHash: 'digest',
        decision: 'allowed',
        outcome: 'succeeded',
        httpStatus: 200,
        durationMs: 1,
      });
    }
    for (const [access, subject] of [
      [alice, 'user:alice'],
      [bob, 'user:bob'],
    ] as const) {
      const grants = (await (await call('/v1/me/grants', access)).json()) as {
        grants: { subject: string }[];
      };
      expect(grants.grants.map((row) => row.subject)).toEqual([subject]);
      const audit = (await (await call('/v1/me/audit/invocations', access)).json()) as {
        invocations: { requestId: string }[];
      };
      expect(audit.invocations.map((row) => row.requestId)).toEqual([subject]);
    }
    expect((await call('/v1/me/grants?subject=user:bob', alice)).status).toBe(400);
  } finally {
    await node.close();
  }
});

it('uses separate Ed25519 identities during rollover and removes expired peer trust', async () => {
  const nodes: TestNode[] = [];
  try {
    for (let i = 0; i < 3; i++) nodes.push(await startNode());
    const [server, old, next] = nodes as [TestNode, TestNode, TestNode];
    const id = 'echo.rollover';
    await publishCapability(server, manifestFor(id, 'echo', ['echo.read']));
    await createGrant(server, { subject: 'user:member', capabilityId: id, scopes: ['echo.read'] });
    await registerPeer(server, old.identity, { endpoint: old.baseUrl });
    const rollover = await adminJson<{ retired: { validUntil: string } }>(
      server,
      `/v1/peers/${old.nodeId}/rollover`,
      {
        method: 'POST',
        body: JSON.stringify({
          replacement: {
            nodeId: next.nodeId,
            name: 'Replacement',
            endpoint: next.baseUrl,
            publicKeyJwk: next.identity.publicKeyJwk,
            trustLevel: 'invoke',
          },
          oldValidUntil: new Date(Date.now() + 60_000).toISOString(),
        }),
      },
    );
    expect(Date.parse(rollover.retired.validUntil)).toBeGreaterThan(Date.now());
    const invoke = (node: TestNode) =>
      clientFor(node.identity, server).invoke({
        capability: { id, version: '1.0.0' },
        subject: 'user:member',
        scopes: ['echo.read'],
      });
    expect((await invoke(old)).ok).toBe(true);
    expect((await invoke(next)).ok).toBe(true);
    await adminJson(server, '/v1/peers', {
      method: 'POST',
      body: JSON.stringify({
        nodeId: old.nodeId,
        name: 'Retired',
        endpoint: old.baseUrl,
        publicKeyJwk: old.identity.publicKeyJwk,
        trustLevel: 'invoke',
        validUntil: new Date(Date.now() - 2_000).toISOString(),
      }),
    });
    expect(await invoke(old)).toMatchObject({ ok: false, error: { code: 'UNKNOWN_ISSUER' } });
    expect((await invoke(next)).ok).toBe(true);
  } finally {
    await Promise.all(nodes.map((node) => node.close()));
  }
});
