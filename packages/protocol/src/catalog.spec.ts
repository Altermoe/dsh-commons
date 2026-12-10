import { describe, expect, it } from 'vitest';
import type { JsonObject } from './json.ts';
import type { CapabilityManifest } from './manifest.ts';
import { keyPairFromSeed, signCanonical } from './signing.ts';
import { PROTOCOL_VERSION } from './version.ts';
import {
  catalogResponseSchema,
  describeCapability,
  nodeDescriptorSchema,
  readVerifiedCatalog,
  verifyCatalogResponse,
} from './catalog.ts';

const signer = await keyPairFromSeed(new Uint8Array(32).fill(3));
const other = await keyPairFromSeed(new Uint8Array(32).fill(4));

const manifest: CapabilityManifest = {
  schemaVersion: 'dsh.manifest/1',
  id: 'echo.echo',
  version: '1.0.0',
  title: 'Echo',
  description: 'Returns its input',
  provider: { id: 'echo', kind: 'local' },
  requiredScopes: ['echo.read'],
  input: { mediaType: 'application/json' },
  output: { mediaType: 'application/json' },
  tags: [],
  publishedAt: '2026-11-16T00:00:00.000Z',
};

async function entryFor(
  value: JsonObject,
  options: { signerId?: string; withSignatureOf?: JsonObject } = {},
): Promise<{ manifest: JsonObject; signer: string; signature: string }> {
  return {
    manifest: value,
    signer: options.signerId ?? signer.nodeId,
    signature: await signCanonical(
      options.withSignatureOf ?? value,
      signer.privateKeyJwk,
      signer.nodeId,
    ),
  };
}

async function responseWith(entries: unknown[]): Promise<unknown> {
  return {
    protocolVersion: PROTOCOL_VERSION,
    nodeId: signer.nodeId,
    generatedAt: '2026-11-16T00:00:00.000Z',
    entries,
  };
}

const raw = manifest as unknown as JsonObject;

describe('readVerifiedCatalog', () => {
  const identity = { expectedNodeId: signer.nodeId, publicKeyJwk: signer.publicKeyJwk };
  it('collects bounded pages and retains signature failures', async () => {
    const entry = await entryFor(raw);
    const tampered = { ...entry, manifest: { ...raw, title: 'Tampered' } };
    const first = {
      protocolVersion: PROTOCOL_VERSION,
      nodeId: signer.nodeId,
      generatedAt: '2026-11-16T00:00:00.000Z',
      entries: [entry],
      next: 'second',
    };
    const result = await readVerifiedCatalog(
      async (cursor) =>
        cursor ? { ...first, next: undefined, entries: [entry, tampered] } : first,
      identity,
    );
    expect(result.entries).toHaveLength(1);
    expect(result.dropped).toMatchObject([{ reason: 'signature_invalid' }]);
    await expect(readVerifiedCatalog(async () => first, identity)).rejects.toMatchObject({
      code: 'CATALOG_SIGNATURE_INVALID',
    });
    await expect(
      readVerifiedCatalog(async () => ({ ...first, nodeId: other.nodeId }), identity),
    ).rejects.toMatchObject({ code: 'CATALOG_SIGNATURE_INVALID' });
    await expect(
      readVerifiedCatalog(
        async () => ({ ...first, entries: Array.from({ length: 1001 }, () => entry) }),
        identity,
      ),
    ).rejects.toMatchObject({ code: 'CATALOG_SIGNATURE_INVALID' });
  });
});

describe('catalogResponseSchema', () => {
  it('requires manifest, signer and signature per entry', async () => {
    expect(catalogResponseSchema.safeParse(await responseWith([await entryFor(raw)])).success).toBe(
      true,
    );
    expect(catalogResponseSchema.safeParse(await responseWith([{ manifest: raw }])).success).toBe(
      false,
    );
  });
});

describe('verifyCatalogResponse', () => {
  it('accepts a correctly signed entry from the expected node', async () => {
    const verification = await verifyCatalogResponse({
      response: await responseWith([await entryFor(raw)]),
      expectedNodeId: signer.nodeId,
      publicKeyJwk: signer.publicKeyJwk,
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(verification.dropped).toEqual([]);
    expect(verification.entries).toHaveLength(1);
    expect(verification.entries[0]?.manifest.id).toBe('echo.echo');
    expect(verification.entries[0]?.signer).toBe(signer.nodeId);
  });

  it('drops entries whose manifest was modified after signing', async () => {
    const tampered = { ...raw, title: 'Injected' };
    const verification = await verifyCatalogResponse({
      response: await responseWith([await entryFor(tampered, { withSignatureOf: raw })]),
      expectedNodeId: signer.nodeId,
      publicKeyJwk: signer.publicKeyJwk,
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(verification.entries).toEqual([]);
    expect(verification.dropped[0]?.reason).toBe('signature_invalid');
  });

  it('drops entries attributed to another signer', async () => {
    const verification = await verifyCatalogResponse({
      response: await responseWith([await entryFor(raw, { signerId: other.nodeId })]),
      expectedNodeId: signer.nodeId,
      publicKeyJwk: signer.publicKeyJwk,
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(verification.dropped[0]?.reason).toBe('signer_mismatch');
  });

  it('drops everything when the response node id differs from the expected peer', async () => {
    const verification = await verifyCatalogResponse({
      response: await responseWith([await entryFor(raw)]),
      expectedNodeId: other.nodeId,
      publicKeyJwk: signer.publicKeyJwk,
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(verification.entries).toEqual([]);
    expect(verification.dropped[0]?.reason).toBe('signer_mismatch');
  });

  it('drops a signed payload that is not a valid manifest', async () => {
    const invalid = { ...raw, id: 'Not A Capability' };
    const verification = await verifyCatalogResponse({
      response: await responseWith([await entryFor(invalid)]),
      expectedNodeId: signer.nodeId,
      publicKeyJwk: signer.publicKeyJwk,
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(verification.dropped[0]?.reason).toBe('manifest_invalid');
  });

  it('drops entries when the peer speaks an unsupported protocol version', async () => {
    const verification = await verifyCatalogResponse({
      response: await responseWith([await entryFor(raw)]),
      expectedNodeId: signer.nodeId,
      publicKeyJwk: signer.publicKeyJwk,
      protocolVersion: 'dsh.envelope/99',
    });
    expect(verification.dropped[0]?.reason).toBe('protocol_incompatible');
  });

  it('keeps valid entries and drops only the broken ones', async () => {
    const verification = await verifyCatalogResponse({
      response: await responseWith([
        await entryFor(raw),
        await entryFor({ ...raw, title: 'Tampered' }, { withSignatureOf: raw }),
      ]),
      expectedNodeId: signer.nodeId,
      publicKeyJwk: signer.publicKeyJwk,
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(verification.entries).toHaveLength(1);
    expect(verification.dropped).toHaveLength(1);
  });

  it('rejects a malformed response envelope', async () => {
    await expect(
      verifyCatalogResponse({
        response: { entries: [] },
        expectedNodeId: signer.nodeId,
        publicKeyJwk: signer.publicKeyJwk,
        protocolVersion: PROTOCOL_VERSION,
      }),
    ).rejects.toThrow();
  });
});

describe('nodeDescriptorSchema', () => {
  const descriptor = {
    protocolVersion: PROTOCOL_VERSION,
    nodeId: signer.nodeId,
    name: 'node-a',
    publicKey: signer.publicKeyJwk,
    supportedProtocolVersions: [PROTOCOL_VERSION],
    endpoints: {
      invocations: 'http://127.0.0.1:1/v1/invocations',
      catalog: 'http://127.0.0.1:1/v1/catalog/capabilities',
      wellKnown: 'http://127.0.0.1:1/.well-known/dsh-commons',
    },
    generatedAt: '2026-11-16T00:00:00.000Z',
  };

  it('accepts legacy descriptors that do not announce their features', () => {
    expect(nodeDescriptorSchema.parse(descriptor)).toEqual(descriptor);
  });

  it('keeps the server version and features, including feature IDs from newer releases', () => {
    const server = {
      version: '0.1.0-rc.1+build.123',
      features: ['node.root-admin', 'node.settings', 'node.future-feature'],
    };
    expect(nodeDescriptorSchema.parse({ ...descriptor, server }).server).toEqual(server);
  });

  it('keeps the node identity usable when optional version metadata is malformed', () => {
    const server = { version: 'latest', features: ['node.settings'] };
    expect(nodeDescriptorSchema.parse({ ...descriptor, server })).toMatchObject(descriptor);
    expect(nodeDescriptorSchema.parse({ ...descriptor, server }).server).toBeUndefined();
  });
});

describe('describeCapability', () => {
  it('formats id@version', () => {
    expect(describeCapability('echo.echo', '1.0.0')).toBe('echo.echo@1.0.0');
  });
});
