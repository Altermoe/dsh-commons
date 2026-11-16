import { describe, expect, it } from 'vitest';
import {
  PROTOCOL_VERSION,
  keyPairFromSeed,
  signCanonical,
  verifyCatalogResponse,
} from '@dsh-commons/protocol';

const node = await keyPairFromSeed(new Uint8Array(32).fill(11));
const attacker = await keyPairFromSeed(new Uint8Array(32).fill(12));

const manifest = {
  schemaVersion: 'dsh.manifest/1',
  id: 'echo.echo',
  version: '1.0.0',
  title: 'Echo',
  description: 'Echoes input',
  provider: { id: 'echo', kind: 'local' },
  requiredScopes: ['echo.read'],
  input: { mediaType: 'application/json' },
  output: { mediaType: 'application/json' },
  tags: [],
  publishedAt: '2026-11-16T00:00:00.000Z',
};

async function verify(entries: unknown[]) {
  return verifyCatalogResponse({
    response: {
      protocolVersion: PROTOCOL_VERSION,
      nodeId: node.nodeId,
      generatedAt: '2026-11-16T00:00:00.000Z',
      entries,
    },
    expectedNodeId: node.nodeId,
    publicKeyJwk: node.publicKeyJwk,
    protocolVersion: PROTOCOL_VERSION,
  });
}

describe('catalog wire contract', () => {
  it('verifies a signed entry', async () => {
    const signature = await signCanonical(manifest, node.privateKeyJwk, node.nodeId);
    const result = await verify([{ manifest, signer: node.nodeId, signature }]);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]?.raw).toEqual(manifest);
  });

  it('drops an entry signed by another key even when the signer field matches', async () => {
    const signature = await signCanonical(manifest, attacker.privateKeyJwk, attacker.nodeId);
    const result = await verify([{ manifest, signer: node.nodeId, signature }]);
    expect(result.entries).toHaveLength(0);
    expect(result.dropped[0]?.reason).toBe('signature_invalid');
  });

  it('drops an entry whose signer field does not match the catalog owner', async () => {
    const signature = await signCanonical(manifest, node.privateKeyJwk, node.nodeId);
    const result = await verify([{ manifest, signer: attacker.nodeId, signature }]);
    expect(result.dropped[0]?.reason).toBe('signer_mismatch');
  });

  it('tolerates unknown manifest fields only if they were signed', async () => {
    const extended = { ...manifest, extra: 'signed' };
    const signedExtended = await signCanonical(extended, node.privateKeyJwk, node.nodeId);
    const result = await verify([
      { manifest: extended, signer: node.nodeId, signature: signedExtended },
    ]);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]?.manifest).not.toHaveProperty('extra');
    expect(result.entries[0]?.raw).toHaveProperty('extra');
  });

  it('drops an entry when an unsigned field is appended', async () => {
    const signature = await signCanonical(manifest, node.privateKeyJwk, node.nodeId);
    const result = await verify([
      { manifest: { ...manifest, injected: true }, signer: node.nodeId, signature },
    ]);
    expect(result.dropped[0]?.reason).toBe('signature_invalid');
  });
});
