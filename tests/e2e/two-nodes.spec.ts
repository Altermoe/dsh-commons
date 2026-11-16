import {
  keyPairFromSeed,
  signCanonical,
  verifyCatalogResponse,
  type InvocationEnvelope,
  type NodeKeyPair,
} from '@dsh-commons/protocol';
import { DshClient } from '@dsh-commons/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminJson,
  auditFor,
  clientFor,
  createGrant,
  errorCodeOf,
  manifestFor,
  postEnvelope,
  publishCapability,
  registerPeer,
  startNode,
  type TestNode,
} from './helpers.ts';

let nodeA: TestNode;
let nodeB: TestNode;
let callerA: NodeKeyPair;
let stranger: NodeKeyPair;
let catalogOnly: NodeKeyPair;

const subjectOf = (identity: NodeKeyPair) => `node:${identity.nodeId}`;

beforeAll(async () => {
  nodeA = await startNode({ DSH_NODE_NAME: 'node-a' });
  nodeB = await startNode({ DSH_NODE_NAME: 'node-b' });

  callerA = await keyPairFromSeed(new Uint8Array(32).fill(31));
  stranger = await keyPairFromSeed(new Uint8Array(32).fill(33));
  catalogOnly = await keyPairFromSeed(new Uint8Array(32).fill(34));

  await publishCapability(nodeB, manifestFor('echo.echo', 'echo', ['echo.read']));

  // B trusts A for invocation; A trusts B for catalog + invocation.
  await registerPeer(nodeB, callerA, { endpoint: nodeA.baseUrl, name: 'node-a' });
  await registerPeer(nodeA, nodeB.identity, { endpoint: nodeB.baseUrl, name: 'node-b' });

  await createGrant(nodeB, {
    subject: subjectOf(callerA),
    capabilityId: 'echo.echo',
    scopes: ['echo.read'],
  });
  await createGrant(nodeB, {
    subject: subjectOf(catalogOnly),
    capabilityId: 'echo.echo',
    scopes: ['echo.read'],
  });
});

afterAll(async () => {
  await Promise.all([nodeA.close(), nodeB.close()]);
});

describe('two independent nodes', () => {
  it('keeps databases and catalogs separate', async () => {
    const catalogA = (await (await fetch(`${nodeA.baseUrl}/v1/catalog/capabilities`)).json()) as {
      entries: unknown[];
    };
    const catalogB = (await (await fetch(`${nodeB.baseUrl}/v1/catalog/capabilities`)).json()) as {
      entries: unknown[];
    };
    expect(catalogA.entries).toEqual([]);
    expect(catalogB.entries).toHaveLength(1);
    expect(nodeA.nodeId).not.toBe(nodeB.nodeId);
  });

  it('reads a peer catalog and verifies its source', async () => {
    const result = await adminJson<{
      peer: { nodeId: string; trustLevel: string };
      entries: { manifest: { id: string } }[];
      dropped: unknown[];
    }>(nodeA, `/v1/peers/${nodeB.nodeId}/catalog`);

    expect(result.peer.nodeId).toBe(nodeB.nodeId);
    expect(result.entries.map((entry) => entry.manifest.id)).toEqual(['echo.echo']);
    expect(result.dropped).toEqual([]);
  });

  it('verifies the catalog with the peer public key via the SDK', async () => {
    const client = clientFor(callerA, nodeB);
    const verification = await client.fetchCatalog({
      nodeId: nodeB.nodeId,
      endpoint: nodeB.baseUrl,
      publicKeyJwk: nodeB.identity.publicKeyJwk,
    });
    expect(verification.entries).toHaveLength(1);
    expect(verification.entries[0]?.signer).toBe(nodeB.nodeId);
  });

  it('invokes a capability on the other node with a cross-node grant', async () => {
    const result = await clientFor(callerA, nodeB).invoke({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: subjectOf(callerA),
      scopes: ['echo.read'],
      input: { from: 'node-a' },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.response.output).toMatchObject({ echo: { from: 'node-a' } });
    }

    const envelope = await clientFor(callerA, nodeB).buildEnvelope({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: subjectOf(callerA),
      scopes: ['echo.read'],
      input: {},
    });
    await postEnvelope(nodeB, envelope);
    const audit = await auditFor(nodeB, envelope.payload.requestId);
    expect(audit[0]).toMatchObject({ decision: 'allowed', outcome: 'succeeded' });
  });
});

describe('cross-node rejection paths', () => {
  it('rejects an issuer that the target node does not trust', async () => {
    const result = await clientFor(stranger, nodeB).invoke({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: subjectOf(callerA),
      scopes: ['echo.read'],
      input: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(401);
      expect(result.error.code).toBe('UNKNOWN_ISSUER');
    }
  });

  it('rejects a forged issuer (signed by another key)', async () => {
    const client = clientFor(stranger, nodeB);
    const envelope = await client.buildEnvelope({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: subjectOf(callerA),
      scopes: ['echo.read'],
      input: {},
    });
    const forged: InvocationEnvelope = {
      payload: { ...envelope.payload, issuer: callerA.nodeId },
      signature: envelope.signature,
    };
    const response = await postEnvelope(nodeB, forged);
    expect(response.status).toBe(401);
    expect(await errorCodeOf(response)).toBe('SIGNATURE_INVALID');
  });

  it('rejects a re-signed payload whose signature does not cover it', async () => {
    const client = clientFor(callerA, nodeB);
    const envelope = await client.buildEnvelope({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: subjectOf(callerA),
      scopes: ['echo.read'],
      input: {},
    });
    const foreignSignature = await signCanonical(
      envelope.payload,
      stranger.privateKeyJwk,
      stranger.nodeId,
    );
    const response = await postEnvelope(nodeB, { ...envelope, signature: foreignSignature });
    expect(response.status).toBe(401);
    expect(await errorCodeOf(response)).toBe('SIGNATURE_INVALID');
  });

  it('rejects a cross-node replay of the same nonce', async () => {
    const client = clientFor(callerA, nodeB);
    const envelope = await client.buildEnvelope({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: subjectOf(callerA),
      scopes: ['echo.read'],
      input: { replay: 'cross-node' },
    });
    expect((await postEnvelope(nodeB, envelope)).status).toBe(200);
    const replay = await postEnvelope(nodeB, envelope);
    expect(replay.status).toBe(409);
    expect(await errorCodeOf(replay)).toBe('REPLAY_DETECTED');
  });

  it('rejects an envelope addressed to another node even with a valid signature', async () => {
    const client = clientFor(nodeB.identity, nodeB);
    const envelope = await client.buildEnvelope({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: subjectOf(nodeB.identity),
      scopes: ['echo.read'],
      input: {},
    });
    const response = await postEnvelope(nodeA, envelope);
    expect(response.status).toBe(401);
    expect(await errorCodeOf(response)).toBe('AUDIENCE_MISMATCH');
  });

  it('rejects an envelope whose clock is outside the tolerance', async () => {
    const skewed = new DshClient({
      nodeId: callerA.nodeId,
      privateKeyJwk: callerA.privateKeyJwk,
      audience: { nodeId: nodeB.nodeId, endpoint: nodeB.baseUrl },
      now: () => new Date(Date.now() - 121_000),
    });
    const result = await skewed.invoke({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: subjectOf(callerA),
      scopes: ['echo.read'],
      input: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(401);
      expect(result.error.code).toBe('ENVELOPE_EXPIRED');
    }
  });

  it('rejects invocations from a catalog-only peer', async () => {
    await registerPeer(nodeB, catalogOnly, {
      endpoint: nodeA.baseUrl,
      name: 'catalog-only',
      trustLevel: 'catalog',
    });

    const catalog = await fetch(`${nodeB.baseUrl}/v1/catalog/capabilities`);
    expect(catalog.status).toBe(200);

    const result = await clientFor(catalogOnly, nodeB).invoke({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: subjectOf(catalogOnly),
      scopes: ['echo.read'],
      input: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('PEER_TRUST_INSUFFICIENT');
  });

  it('drops catalog entries from a peer whose key does not match', async () => {
    await registerPeer(
      nodeA,
      { nodeId: stranger.nodeId, publicKeyJwk: stranger.publicKeyJwk },
      { endpoint: nodeB.baseUrl, name: 'impostor', trustLevel: 'catalog' },
    );

    const result = await adminJson<{ entries: unknown[]; dropped: { reason: string }[] }>(
      nodeA,
      `/v1/peers/${stranger.nodeId}/catalog`,
    );
    expect(result.entries).toEqual([]);
    expect(result.dropped[0]?.reason).toBe('signer_mismatch');
  });

  it('rejects invocations after the peer is revoked and keeps the audit trail', async () => {
    const client = clientFor(callerA, nodeB);
    const envelope = await client.buildEnvelope({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: subjectOf(callerA),
      scopes: ['echo.read'],
      input: {},
    });

    await adminJson(nodeB, `/v1/peers/${callerA.nodeId}`, { method: 'DELETE' });
    const response = await postEnvelope(nodeB, envelope);
    expect(response.status).toBe(401);
    expect(await errorCodeOf(response)).toBe('UNKNOWN_ISSUER');

    const audit = await auditFor(nodeB, envelope.payload.requestId);
    expect(audit[0]).toMatchObject({
      decision: 'denied',
      outcome: 'rejected',
      errorCode: 'UNKNOWN_ISSUER',
      httpStatus: 401,
    });

    // Restoring trust makes the same node usable again (new envelope, new nonce).
    await registerPeer(nodeB, callerA, { endpoint: nodeA.baseUrl, name: 'node-a' });
    const restored = await client.invoke({
      capability: { id: 'echo.echo', version: '1.0.0' },
      subject: subjectOf(callerA),
      scopes: ['echo.read'],
      input: {},
    });
    expect(restored.ok).toBe(true);
  });
});

describe('catalog source verification', () => {
  it('verifies every entry independently, dropping only bad ones', async () => {
    const response = await fetch(`${nodeB.baseUrl}/v1/catalog/capabilities`);
    const body = (await response.json()) as { entries: unknown[] };
    const verification = await verifyCatalogResponse({
      response: body,
      expectedNodeId: nodeB.nodeId,
      publicKeyJwk: nodeB.identity.publicKeyJwk,
      protocolVersion: 'dsh.envelope/1',
    });
    expect(verification.entries).toHaveLength(1);
    expect(verification.dropped).toEqual([]);
  });
});
