import {
  keyPairFromSeed,
  nodeDescriptorSchema,
  signCanonical,
  type EnvelopePayload,
  type InvocationEnvelope,
  type NodeKeyPair,
} from '@dsh-commons/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditFor,
  clientFor,
  createGrant,
  errorCodeOf,
  manifestFor,
  postEnvelope,
  postRaw,
  publishCapability,
  registerPeer,
  retireCapability,
  revokeGrant,
  startNode,
  type TestNode,
} from './helpers.ts';

let node: TestNode;
let caller: NodeKeyPair;
let stranger: NodeKeyPair;
let catalogOnly: NodeKeyPair;

const alice = 'user:alice';

async function resign(
  identity: NodeKeyPair,
  payload: EnvelopePayload,
): Promise<InvocationEnvelope> {
  return {
    payload,
    signature: await signCanonical(payload, identity.privateKeyJwk, identity.nodeId),
  };
}

beforeAll(async () => {
  node = await startNode({ DSH_PROVIDER_TIMEOUT_MS: '800' });
  caller = await keyPairFromSeed(new Uint8Array(32).fill(21));
  stranger = await keyPairFromSeed(new Uint8Array(32).fill(22));
  catalogOnly = await keyPairFromSeed(new Uint8Array(32).fill(23));

  await publishCapability(node, manifestFor('echo.echo', 'echo', ['echo.read']));
  await publishCapability(node, manifestFor('sleep.sleep', 'sleep', ['sleep.run']));
  await publishCapability(node, manifestFor('retired.capability', 'echo', ['echo.read']));

  await registerPeer(node, caller, { endpoint: 'http://127.0.0.1:1', name: 'caller' });
  await registerPeer(node, catalogOnly, {
    endpoint: 'http://127.0.0.1:1',
    name: 'catalog-only',
    trustLevel: 'catalog',
  });

  await createGrant(node, { subject: alice, capabilityId: 'echo.echo', scopes: ['echo.read'] });
  await createGrant(node, {
    subject: alice,
    capabilityId: 'retired.capability',
    scopes: ['echo.read'],
  });
  await createGrant(node, {
    subject: 'user:carol',
    capabilityId: 'sleep.sleep',
    scopes: ['sleep.run'],
  });
  await createGrant(node, {
    subject: 'user:revoked',
    capabilityId: 'echo.echo',
    scopes: ['echo.read'],
  }).then((grantId) => revokeGrant(node, grantId));
  await createGrant(node, {
    subject: 'user:expired',
    capabilityId: 'echo.echo',
    scopes: ['echo.read'],
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
  });

  await retireCapability(node, 'retired.capability');
});

afterAll(async () => {
  await node.close();
});

describe('node surface', () => {
  it('serves health, readiness and the well-known descriptor', async () => {
    const health = await fetch(`${node.baseUrl}/health`);
    expect(health.status).toBe(200);
    expect((await health.json()) as { status: string }).toMatchObject({ status: 'ok' });

    const ready = await fetch(`${node.baseUrl}/ready`);
    expect(ready.status).toBe(200);
    expect((await ready.json()) as { database: string }).toMatchObject({ database: 'ok' });

    const identityResponse = await fetch(`${node.baseUrl}/.well-known/dsh-commons`);
    expect(identityResponse.headers.get('cache-control')).toBe('no-store');
    const descriptor = nodeDescriptorSchema.parse(await identityResponse.json());
    expect(descriptor.nodeId).toBe(node.nodeId);
    expect(descriptor.publicKey.x).toBe(node.identity.publicKeyJwk.x);
    expect(descriptor.server?.features).toEqual(['node.root-admin', 'node.settings']);
  });

  it('exposes a signed public catalog', async () => {
    const catalog = (await (await fetch(`${node.baseUrl}/v1/catalog/capabilities`)).json()) as {
      nodeId: string;
      entries: { manifest: { id: string }; signer: string; signature: string }[];
    };
    expect(catalog.nodeId).toBe(node.nodeId);
    const ids = catalog.entries.map((entry) => entry.manifest.id).sort();
    expect(ids).toEqual(['echo.echo', 'sleep.sleep']);
    for (const entry of catalog.entries) {
      expect(entry.signer).toBe(node.nodeId);
      expect(entry.signature.length).toBeGreaterThan(20);
    }
  });

  it('requires an admin token on operator endpoints', async () => {
    const response = await postRaw(node, {});
    expect(response.status).toBe(400);
    const grants = await fetch(`${node.baseUrl}/v1/grants`, { method: 'POST' });
    expect(grants.status).toBe(401);
    expect(await errorCodeOf(grants)).toBe('UNAUTHENTICATED');
  });

  it('rejects malformed envelopes and audits the attempt', async () => {
    const response = await postRaw(node, { payload: { nonsense: true } });
    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('BAD_REQUEST');
    const rows = await auditFor(node, 'unparsed');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]).toMatchObject({ decision: 'denied', outcome: 'rejected', httpStatus: 400 });
  });
});

describe('authorized invocation (P0-A happy path)', () => {
  it('invokes a capability and records a succeeded audit row', async () => {
    const client = clientFor(caller, node);
    const envelope = await client.buildEnvelope({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: alice,
      scopes: ['echo.read'],
      input: { hello: 'world' },
    });

    const response = await postEnvelope(node, envelope);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      providerId: string;
      output: { echo: { hello: string } };
      status: string;
    };
    expect(body.providerId).toBe('echo');
    expect(body.output.echo).toEqual({ hello: 'world' });
    expect(body.status).toBe('succeeded');

    const audit = await auditFor(node, envelope.payload.requestId);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      decision: 'allowed',
      outcome: 'succeeded',
      httpStatus: 200,
      errorCode: null,
    });
    expect(audit[0]?.requestHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects a subject without a grant without leaking capability details', async () => {
    const client = clientFor(caller, node);
    const result = await client.invoke({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: 'user:bob',
      scopes: ['echo.read'],
      input: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
      expect(result.error.code).toBe('NO_GRANT');
      expect(JSON.stringify(result.error)).not.toContain('availableVersions');
    }
  });

  it('rejects a revoked grant immediately', async () => {
    const result = await clientFor(caller, node).invoke({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: 'user:revoked',
      scopes: ['echo.read'],
      input: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('GRANT_REVOKED');
  });

  it('rejects an expired grant', async () => {
    const result = await clientFor(caller, node).invoke({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: 'user:expired',
      scopes: ['echo.read'],
      input: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('GRANT_EXPIRED');
  });

  it('rejects a request that asks for an uncovered scope', async () => {
    const result = await clientFor(caller, node).invoke({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: alice,
      scopes: ['echo.read', 'echo.admin'],
      input: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('SCOPE_INSUFFICIENT');
      expect(result.error.details).toEqual({ missingScopes: ['echo.admin'] });
    }
  });

  it('distinguishes unknown capability, wrong version and retired capability', async () => {
    const client = clientFor(caller, node);
    const unknown = await client.invoke({
      capability: { id: 'missing.capability', version: '1.0.0' },
      subject: alice,
      scopes: [],
      input: {},
    });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.status).toBe(404);
      expect(unknown.error.code).toBe('CAPABILITY_NOT_FOUND');
    }

    const wrongVersion = await client.invoke({
      capability: { id: 'echo.echo', version: '9.9.9' },
      subject: alice,
      scopes: [],
      input: {},
    });
    expect(wrongVersion.ok).toBe(false);
    if (!wrongVersion.ok) {
      expect(wrongVersion.status).toBe(409);
      expect(wrongVersion.error.code).toBe('CAPABILITY_VERSION_MISMATCH');
    }

    const retired = await client.invoke({
      capability: { id: 'retired.capability', version: '1.0.0' },
      subject: alice,
      scopes: ['echo.read'],
      input: {},
    });
    expect(retired.ok).toBe(false);
    if (!retired.ok) {
      expect(retired.status).toBe(404);
      expect(retired.error.code).toBe('CAPABILITY_RETIRED');
    }
  });
});

describe('provider behaviour', () => {
  it('returns 504 when the provider exceeds its budget', async () => {
    const client = clientFor(caller, node);
    const result = await client.invoke({
      capability: { id: 'sleep.sleep', version: '1.0.0' },
      subject: 'user:carol',
      scopes: ['sleep.run'],
      input: { ms: 3_000 },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(504);
      expect(result.error.code).toBe('PROVIDER_TIMEOUT');
    }
  });

  it('maps a provider rejection to its protocol code and audits failed', async () => {
    const client = clientFor(caller, node);
    const envelope = await client.buildEnvelope({
      capability: { id: 'sleep.sleep', version: '1.0.0' },
      subject: 'user:carol',
      scopes: ['sleep.run'],
      input: { ms: -1 },
    });
    const response = await postEnvelope(node, envelope);
    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('BAD_REQUEST');

    const audit = await auditFor(node, envelope.payload.requestId);
    expect(audit[0]).toMatchObject({
      decision: 'allowed',
      outcome: 'failed',
      errorCode: 'BAD_REQUEST',
    });
  });

  it('does not execute a timed out provider twice', async () => {
    const client = clientFor(caller, node);
    const envelope = await client.buildEnvelope({
      capability: { id: 'sleep.sleep', version: '1.0.0' },
      subject: 'user:carol',
      scopes: ['sleep.run'],
      input: { ms: 2_000 },
    });
    const started = Date.now();
    const response = await postEnvelope(node, envelope);
    expect(response.status).toBe(504);
    expect(Date.now() - started).toBeLessThan(1_500);

    const audit = await auditFor(node, envelope.payload.requestId);
    expect(audit[0]).toMatchObject({
      decision: 'allowed',
      outcome: 'timed_out',
      errorCode: 'PROVIDER_TIMEOUT',
      httpStatus: 504,
    });
  });
});

describe('authentication and replay', () => {
  it('rejects a tampered signature', async () => {
    const client = clientFor(caller, node);
    const envelope = await client.buildEnvelope({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: alice,
      scopes: ['echo.read'],
      input: { amount: 1 },
    });
    const tampered: InvocationEnvelope = {
      ...envelope,
      payload: { ...envelope.payload, input: { amount: 1_000_000 } },
    };
    const response = await postEnvelope(node, tampered);
    expect(response.status).toBe(401);
    expect(await errorCodeOf(response)).toBe('SIGNATURE_INVALID');
    const audit = await auditFor(node, envelope.payload.requestId);
    expect(audit[0]).toMatchObject({ decision: 'denied', outcome: 'rejected' });
  });

  it('rejects an issuer that is not a trusted peer', async () => {
    const result = await clientFor(stranger, node).invoke({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: alice,
      scopes: ['echo.read'],
      input: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(401);
      expect(result.error.code).toBe('UNKNOWN_ISSUER');
      expect(JSON.stringify(result.error)).not.toContain('echo.echo');
    }
  });

  it('rejects an envelope addressed to another node', async () => {
    const client = clientFor(caller, node);
    const envelope = await client.buildEnvelope({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: alice,
      scopes: ['echo.read'],
      input: {},
    });
    const otherAudience = await resign(caller, {
      ...envelope.payload,
      audience: `dsh:${'z'.repeat(43)}`,
    });
    const response = await postEnvelope(node, otherAudience);
    expect(response.status).toBe(401);
    expect(await errorCodeOf(response)).toBe('AUDIENCE_MISMATCH');
  });

  it('rejects an expired envelope beyond the skew tolerance', async () => {
    const client = clientFor(caller, node);
    const envelope = await client.buildEnvelope({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: alice,
      scopes: ['echo.read'],
      input: {},
    });
    const stale = await resign(caller, {
      ...envelope.payload,
      issuedAt: new Date(Date.now() - 120_000).toISOString(),
      expiresAt: new Date(Date.now() - 61_000).toISOString(),
    });
    const response = await postEnvelope(node, stale);
    expect(response.status).toBe(401);
    expect(await errorCodeOf(response)).toBe('ENVELOPE_EXPIRED');
  });

  it('rejects an envelope issued in the future beyond the skew tolerance', async () => {
    const client = clientFor(caller, node);
    const envelope = await client.buildEnvelope({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: alice,
      scopes: ['echo.read'],
      input: {},
    });
    const future = await resign(caller, {
      ...envelope.payload,
      issuedAt: new Date(Date.now() + 61_000).toISOString(),
      expiresAt: new Date(Date.now() + 121_000).toISOString(),
    });
    const response = await postEnvelope(node, future);
    expect(response.status).toBe(401);
    expect(await errorCodeOf(response)).toBe('ENVELOPE_NOT_YET_VALID');
  });

  it('rejects an unsupported protocol version explicitly', async () => {
    const client = clientFor(caller, node);
    const envelope = await client.buildEnvelope({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: alice,
      scopes: ['echo.read'],
      input: {},
    });
    const unsupported = await resign(caller, {
      ...envelope.payload,
      protocolVersion: 'dsh.envelope/9',
    });
    const response = await postEnvelope(node, unsupported);
    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('PROTOCOL_VERSION_UNSUPPORTED');
  });

  it('rejects a replayed nonce and audits it', async () => {
    const client = clientFor(caller, node);
    const envelope = await client.buildEnvelope({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: alice,
      scopes: ['echo.read'],
      input: { replay: true },
    });

    const first = await postEnvelope(node, envelope);
    expect(first.status).toBe(200);

    const second = await postEnvelope(node, envelope);
    expect(second.status).toBe(409);
    expect(await errorCodeOf(second)).toBe('REPLAY_DETECTED');

    const audit = await auditFor(node, envelope.payload.requestId);
    expect(audit.map((row) => row.outcome).sort()).toEqual(['rejected', 'succeeded']);
  });
});

describe('peer trust levels', () => {
  it('lets a catalog-only peer read the catalog but not invoke', async () => {
    const catalog = await fetch(`${node.baseUrl}/v1/catalog/capabilities`);
    expect(catalog.status).toBe(200);

    const result = await clientFor(catalogOnly, node).invoke({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: alice,
      scopes: ['echo.read'],
      input: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
      expect(result.error.code).toBe('PEER_TRUST_INSUFFICIENT');
    }
  });
});
