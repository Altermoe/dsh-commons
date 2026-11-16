import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { generateNodeKeyPair, type NodeKeyPair } from '@dsh-commons/protocol';
import { DshClient } from '@dsh-commons/sdk';
import {
  CommonsGateway,
  loadIdentity,
  parseDshCommonsConfig,
  type GatewayOptions,
} from '@dsh-commons/dsh-adapter';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN_TOKEN,
  adminJson,
  auditFor,
  createGrant,
  manifestFor,
  publishCapability,
  registerPeer,
  startNode,
  type TestNode,
} from './helpers.ts';

let local: TestNode;
let peer: TestNode;
let pluginIdentity: Awaited<ReturnType<typeof loadIdentity>>;
let config: ReturnType<typeof parseDshCommonsConfig>;
let gateway: CommonsGateway;
let proxy: { baseUrl: string; close(): Promise<void> };
let downEndpoint: string;
let downIdentity: NodeKeyPair;

function buildGateway(overrides: Partial<GatewayOptions> = {}): CommonsGateway {
  return new CommonsGateway({
    identity: pluginIdentity,
    ...(config.node === undefined ? {} : { node: config.node }),
    peers: config.peers,
    ...(config.subject === undefined ? {} : { subject: config.subject }),
    admin: { token: ADMIN_TOKEN },
    timeoutMs: config.limits.timeoutMs,
    envelopeTtlSeconds: config.limits.envelopeTtlSeconds,
    ...overrides,
  });
}

async function unusedEndpoint(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error === undefined ? resolve() : reject(error)));
  });
  return `http://127.0.0.1:${port}`;
}

/**
 * Real HTTP proxy in front of the peer node that tampers with one signed
 * catalog entry. The gateway still talks HTTP; only the remote payload is bad,
 * so signature verification must drop the entry.
 */
async function startTamperedCatalogProxy(upstream: string): Promise<{
  baseUrl: string;
  close(): Promise<void>;
}> {
  const server: Server = createServer((request, response) => {
    void (async () => {
      if (request.method === 'GET' && request.url?.startsWith('/v1/catalog/capabilities')) {
        const upstreamResponse = await fetch(`${upstream}/v1/catalog/capabilities`);
        const body = (await upstreamResponse.json()) as {
          entries: { manifest: Record<string, unknown> }[];
        };
        const entries = body.entries.map((entry, index) =>
          index === 0
            ? { ...entry, manifest: { ...entry.manifest, title: 'Tampered title' } }
            : entry,
        );
        const payload = JSON.stringify({ ...body, entries });
        response.writeHead(200, {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
        });
        response.end(payload);
        return;
      }
      const payload = JSON.stringify({
        error: { code: 'NOT_FOUND', message: 'proxy: unknown path' },
      });
      response.writeHead(404, {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(payload),
      });
      response.end(payload);
    })().catch(() => {
      response.destroy();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined ? resolve() : reject(error)));
      }),
  };
}

beforeAll(async () => {
  local = await startNode({ DSH_NODE_NAME: 'node-a' });
  peer = await startNode({ DSH_NODE_NAME: 'node-b' });

  // The peer trusts the local node for signed invocations.
  await registerPeer(peer, local.identity, { endpoint: local.baseUrl, name: 'node-a' });
  // The local node trusts the peer for catalog operations used by admin IM publish.
  await registerPeer(local, peer.identity, { endpoint: peer.baseUrl, name: 'node-b' });

  await publishCapability(local, manifestFor('local.echo', 'echo', ['echo.read']));
  await publishCapability(peer, manifestFor('echo.echo', 'echo', ['echo.read']));
  await publishCapability(peer, manifestFor('echo.locked', 'echo', ['locked.read']));

  await createGrant(peer, {
    subject: `node:${local.nodeId}`,
    capabilityId: 'echo.echo',
    scopes: ['echo.read'],
  });

  proxy = await startTamperedCatalogProxy(peer.baseUrl);
  downEndpoint = await unusedEndpoint();
  downIdentity = await generateNodeKeyPair();

  config = parseDshCommonsConfig(
    {
      node: { alias: 'local', endpoint: local.baseUrl },
      peers: [
        {
          alias: 'peer',
          endpoint: peer.baseUrl,
          nodeId: peer.nodeId,
          publicKeyJwk: peer.identity.publicKeyJwk,
        },
        {
          alias: 'tampered',
          endpoint: proxy.baseUrl,
          nodeId: peer.nodeId,
          publicKeyJwk: peer.identity.publicKeyJwk,
        },
        {
          alias: 'down',
          endpoint: downEndpoint,
          nodeId: downIdentity.nodeId,
          publicKeyJwk: downIdentity.publicKeyJwk,
        },
      ],
      admin: { enabled: true, tokenKey: 'DSH_COMMONS_ADMIN_TOKEN' },
      limits: { timeoutMs: 4000, envelopeTtlSeconds: 30, maxOutputChars: 4000 },
    },
    { env: { DSH_PRIVATE_KEY_JWK: JSON.stringify(local.identity) } },
  );
  pluginIdentity = await loadIdentity(config);
  expect(pluginIdentity.nodeId).toBe(local.nodeId);
  gateway = buildGateway();
});

afterAll(async () => {
  await proxy.close();
  await Promise.all([local.close(), peer.close()]);
});

describe('CommonsGateway over real node HTTP', () => {
  it('exposes the local node and every pinned peer', () => {
    const nodes = gateway.nodes();
    expect(nodes.map((node) => [node.alias, node.kind])).toEqual([
      ['local', 'local'],
      ['peer', 'peer'],
      ['tampered', 'peer'],
      ['down', 'peer'],
    ]);
    expect(gateway.node('local')?.nodeId).toBe(local.nodeId);
    expect(gateway.node('peer')?.nodeId).toBe(peer.nodeId);
    expect(gateway.node('peer')?.publicKeyJwk).toEqual(peer.identity.publicKeyJwk);
    expect(gateway.node('missing')).toBeUndefined();
    expect(gateway.subject).toBe(`node:${local.nodeId}`);
    expect(gateway.admin).toBeDefined();
  });

  it('describes the local node and a peer', async () => {
    const localDescriptor = await gateway.descriptor('local');
    expect(localDescriptor.nodeId).toBe(local.nodeId);
    expect(localDescriptor.name).toBe('node-a');
    expect(localDescriptor.publicKey).toEqual(local.identity.publicKeyJwk);
    expect(localDescriptor.endpoints.invocations).toBe(`${local.baseUrl}/v1/invocations`);

    const peerDescriptor = await gateway.descriptor('peer');
    expect(peerDescriptor.nodeId).toBe(peer.nodeId);
    expect(peerDescriptor.name).toBe('node-b');
    expect(peerDescriptor.endpoints.catalog).toBe(`${peer.baseUrl}/v1/catalog/capabilities`);
  });

  it('reports health without rejecting for an unreachable peer', async () => {
    const statuses = await gateway.status();
    const byAlias = new Map(statuses.map((status) => [status.alias, status]));
    expect(byAlias.get('local')).toMatchObject({ online: true, name: 'node-a' });
    expect(byAlias.get('peer')).toMatchObject({ online: true, name: 'node-b' });
    expect(byAlias.get('down')).toMatchObject({ online: false, nodeId: downIdentity.nodeId });
    expect(byAlias.get('down')?.error).toContain('PEER_UNREACHABLE');
    expect(byAlias.get('tampered')?.online).toBe(false);
  });

  it('reads and verifies the local catalog against the configured identity', async () => {
    const snapshot = await gateway.catalog('local');
    expect(snapshot.node).toMatchObject({
      alias: 'local',
      kind: 'local',
      endpoint: local.baseUrl,
      nodeId: local.nodeId,
    });
    expect(snapshot.entries.map((entry) => entry.manifest.id)).toContain('local.echo');
    expect(snapshot.entries.every((entry) => entry.signer === local.nodeId)).toBe(true);
    expect(snapshot.dropped).toEqual([]);
  });

  it('reads and verifies the peer catalog', async () => {
    const snapshot = await gateway.catalog('peer');
    expect(snapshot.node).toMatchObject({
      alias: 'peer',
      kind: 'peer',
      endpoint: peer.baseUrl,
      nodeId: peer.nodeId,
    });
    expect(snapshot.entries.map((entry) => entry.manifest.id)).toEqual(
      expect.arrayContaining(['echo.echo', 'echo.locked']),
    );
    expect(snapshot.dropped).toEqual([]);
  });

  it('drops a tampered peer catalog entry but keeps valid entries', async () => {
    const snapshot = await gateway.catalog('tampered');
    expect(snapshot.entries).toHaveLength(1);
    expect(snapshot.entries[0]?.manifest.id).toBe('echo.locked');
    expect(snapshot.dropped).toHaveLength(1);
    expect(snapshot.dropped[0]).toMatchObject({ reason: 'signature_invalid', signer: peer.nodeId });
  });

  it('fetches one capability manifest and preserves protocol error codes', async () => {
    const manifest = await gateway.manifest('peer', 'echo.echo', '1.0.0');
    expect(manifest).toMatchObject({
      id: 'echo.echo',
      version: '1.0.0',
      provider: { id: 'echo', kind: 'local' },
      requiredScopes: ['echo.read'],
    });

    await expect(gateway.manifest('peer', 'echo.missing', '1.0.0')).rejects.toMatchObject({
      code: 'CAPABILITY_NOT_FOUND',
      httpStatus: 404,
    });
    await expect(gateway.manifest('peer', 'echo.echo', '9.9.9')).rejects.toMatchObject({
      code: 'CAPABILITY_VERSION_MISMATCH',
      httpStatus: 409,
    });
  });

  it('invokes a peer capability with a signed envelope and records the audit trail', async () => {
    const result = await gateway.invoke({
      node: 'peer',
      capability: { id: 'echo.echo', version: '1.0.0' },
      input: { hello: 'world' },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(`invocation failed: ${result.error.code}`);
    expect(result.response.capability).toEqual({ id: 'echo.echo', version: '1.0.0' });
    expect(result.response.providerId).toBe('echo');
    expect(result.response.output).toMatchObject({
      echo: { hello: 'world' },
      subject: `node:${local.nodeId}`,
      scopes: ['echo.read'],
    });
    expect(result.attempts).toBe(1);

    const audit = await auditFor(peer, result.response.requestId);
    expect(audit[0]).toMatchObject({ decision: 'allowed', outcome: 'succeeded' });
  });

  it('fails with NO_GRANT when the subject has no grant', async () => {
    const result = await gateway.invoke({
      node: 'peer',
      capability: { id: 'echo.locked', version: '1.0.0' },
      input: {},
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected the invocation to be rejected');
    expect(result.status).toBe(403);
    expect(result.error.code).toBe('NO_GRANT');
    expect(result.attempts).toBe(1);
    expect(result.retryable).toBe(false);
  });

  it('lets the caller add an idempotency key without changing the authorization flow', async () => {
    const result = await gateway.invoke({
      node: 'peer',
      capability: { id: 'echo.echo', version: '1.0.0' },
      input: { hello: 'again' },
      idempotencyKey: 'e2e-idempotency-key-0001',
    });
    expect(result.ok).toBe(true);
  });

  it('refuses to invoke the local node and reports unknown aliases', async () => {
    await expect(
      gateway.invoke({
        node: 'local',
        capability: { id: 'local.echo', version: '1.0.0' },
        input: {},
      }),
    ).rejects.toMatchObject({ code: 'COMMONS_PLUGIN_LOCAL_NOT_INVOCABLE' });

    await expect(
      gateway.invoke({
        node: 'missing',
        capability: { id: 'echo.echo', version: '1.0.0' },
        input: {},
      }),
    ).rejects.toMatchObject({ code: 'COMMONS_PLUGIN_UNKNOWN_NODE' });
  });

  it('fails closed for an unreachable peer', async () => {
    await expect(gateway.descriptor('down')).rejects.toMatchObject({ code: 'PEER_UNREACHABLE' });
    await expect(gateway.catalog('down')).rejects.toMatchObject({ code: 'PEER_UNREACHABLE' });
    await expect(
      gateway.invoke({
        node: 'down',
        capability: { id: 'echo.echo', version: '1.0.0' },
        input: {},
      }),
    ).rejects.toMatchObject({ code: 'PEER_UNREACHABLE' });
  });
});

describe('CommonsGateway admin API over real node HTTP', () => {
  it('creates, lists and revokes a grant against the local node', async () => {
    const admin = gateway.admin;
    expect(admin).toBeDefined();
    if (admin === undefined) return;

    const created = (await admin.createGrant({
      subject: 'user:panel-operator',
      capabilityId: 'local.echo',
      scopes: ['echo.read'],
      expiresAt: '2027-01-01T00:00:00.000Z',
    })) as { grantId: string; subject: string; scopes: string[] };

    expect(created.subject).toBe('user:panel-operator');
    expect(created.scopes).toEqual(['echo.read']);
    expect(created.grantId).toMatch(/^[0-9a-f-]{36}$/);

    const grants = (await admin.listGrants()) as { grantId: string }[];
    expect(grants.map((grant) => grant.grantId)).toContain(created.grantId);

    const revoked = (await admin.revokeGrant(created.grantId)) as { revokedAt: string | null };
    expect(revoked.revokedAt).not.toBeNull();
  });

  it('publishes and retires a capability on the local node', async () => {
    const admin = gateway.admin;
    if (admin === undefined) throw new Error('admin expected');

    const manifest = manifestFor('admin.demo', 'echo', []);
    const published = (await admin.publish(manifest)) as { id: string; status: string };
    expect(published).toMatchObject({ id: 'admin.demo', status: 'published' });
    expect((await gateway.catalog('local')).entries.map((entry) => entry.manifest.id)).toContain(
      'admin.demo',
    );

    const retired = (await admin.retire('admin.demo', '1.0.0')) as { status: string };
    expect(retired.status).toBe('retired');
    expect(
      (await gateway.catalog('local')).entries.map((entry) => entry.manifest.id),
    ).not.toContain('admin.demo');
  });

  it('upserts, lists and revokes a peer', async () => {
    const admin = gateway.admin;
    if (admin === undefined) throw new Error('admin expected');
    const dummy = await generateNodeKeyPair();

    const upserted = (await admin.upsertPeer({
      nodeId: dummy.nodeId,
      name: 'node-dummy',
      endpoint: 'http://127.0.0.1:1',
      publicKeyJwk: dummy.publicKeyJwk,
      trustLevel: 'catalog',
    })) as { nodeId: string; name: string; trustLevel: string };
    expect(upserted).toMatchObject({
      nodeId: dummy.nodeId,
      name: 'node-dummy',
      trustLevel: 'catalog',
    });

    const active = (await admin.listPeers()) as { nodeId: string }[];
    expect(active.map((entry) => entry.nodeId)).toContain(dummy.nodeId);

    await admin.revokePeer(dummy.nodeId);
    const afterRevoke = (await admin.listPeers()) as { nodeId: string }[];
    expect(afterRevoke.map((entry) => entry.nodeId)).not.toContain(dummy.nodeId);
    const includingRevoked = (await admin.listPeers(true)) as {
      nodeId: string;
      revokedAt: string;
    }[];
    expect(
      includingRevoked.find((entry) => entry.nodeId === dummy.nodeId)?.revokedAt,
    ).not.toBeNull();
  });

  it('lists the invocation audit trail recorded by the local node', async () => {
    const admin = gateway.admin;
    if (admin === undefined) throw new Error('admin expected');

    // A separate caller key lets the local node accept a signed invocation.
    const caller = await generateNodeKeyPair();
    await registerPeer(local, caller, {
      endpoint: 'http://127.0.0.1:1',
      name: 'audit-caller',
      trustLevel: 'invoke',
    });
    await createGrant(local, {
      subject: `node:${caller.nodeId}`,
      capabilityId: 'local.echo',
      scopes: ['echo.read'],
    });

    const client = new DshClient({
      nodeId: caller.nodeId,
      privateKeyJwk: caller.privateKeyJwk,
      audience: { nodeId: local.nodeId, endpoint: local.baseUrl },
      timeoutMs: 5000,
    });
    const invocation = await client.invoke({
      capability: { id: 'local.echo', version: '1.0.0' },
      subject: `node:${caller.nodeId}`,
      scopes: ['echo.read'],
      input: { source: 'audit-test' },
    });
    expect(invocation.ok).toBe(true);
    if (!invocation.ok) throw new Error('local invocation failed');

    const audit = (await admin.listAudit(50)) as { requestId: string; decision: string }[];
    const entry = audit.find((row) => row.requestId === invocation.response.requestId);
    expect(entry).toMatchObject({ decision: 'allowed' });
  });

  it('publishes the peer catalog into an IM channel', async () => {
    const admin = gateway.admin;
    if (admin === undefined) throw new Error('admin expected');

    const result = (await admin.publishIm('chan-e2e', peer.nodeId)) as {
      posted: { body: string };
      entries: { id: string }[];
    };
    expect(result.entries.map((entry) => entry.id)).toEqual(
      expect.arrayContaining(['echo.echo', 'echo.locked']),
    );
    expect(result.posted.body).toContain('echo.echo');

    const messages = await adminJson<{ messages: { body: string }[] }>(
      local,
      '/v1/im/channels/chan-e2e/messages',
    );
    expect(messages.messages[0]?.body).toContain('echo.echo');
  });

  it('maps a bad admin token to UNAUTHENTICATED', async () => {
    const wrongToken = buildGateway({ admin: { token: 'definitely-not-the-admin-token' } });
    await expect(wrongToken.admin?.listGrants()).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
      httpStatus: 401,
    });
  });

  it('is absent when admin or the local node is not configured', () => {
    expect(buildGateway({ admin: undefined }).admin).toBeUndefined();
    expect(buildGateway({ node: undefined }).admin).toBeUndefined();
  });
});
