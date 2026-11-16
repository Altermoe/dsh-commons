import { describe, expect, it } from 'vitest';
import {
  PROTOCOL_VERSION,
  canonicalJson,
  checkValidityWindow,
  envelopePayloadSchema,
  isSupportedProtocolVersion,
  keyPairFromSeed,
  signCanonical,
  verifyCanonical,
} from '@dsh-commons/protocol';

const signer = await keyPairFromSeed(new Uint8Array(32).fill(9));

/** Wire example copied from specs/001-cross-node-invocation/spec.md §5.2. */
const wireExample = {
  protocolVersion: PROTOCOL_VERSION,
  requestId: '3f1c2b9e-6d4a-4b0f-8c39-0f9b1c2d3e4f',
  issuer: signer.nodeId,
  audience: `dsh:${'b'.repeat(43)}`,
  capability: { id: 'echo.echo', version: '1.0.0' },
  subject: 'user:alice',
  scopes: ['echo.read'],
  issuedAt: '2026-11-16T06:00:00.000Z',
  expiresAt: '2026-11-16T06:01:00.000Z',
  nonce: '5b2e4c1a-9f3d-4e6b-8a71-2c4d5e6f7a8b',
  input: {},
};

describe('envelope wire contract', () => {
  it('parses the documented example', () => {
    const parsed = envelopePayloadSchema.parse(wireExample);
    expect(parsed.protocolVersion).toBe('dsh.envelope/1');
    expect(parsed.issuer).toBe(signer.nodeId);
  });

  it('produces a stable canonical encoding', () => {
    expect(canonicalJson(wireExample)).toBe(
      '{"audience":"dsh:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","capability":{"id":"echo.echo","version":"1.0.0"},"expiresAt":"2026-11-16T06:01:00.000Z","input":{},"issuedAt":"2026-11-16T06:00:00.000Z","issuer":"' +
        signer.nodeId +
        '","nonce":"5b2e4c1a-9f3d-4e6b-8a71-2c4d5e6f7a8b","protocolVersion":"dsh.envelope/1","requestId":"3f1c2b9e-6d4a-4b0f-8c39-0f9b1c2d3e4f","scopes":["echo.read"],"subject":"user:alice"}',
    );
  });

  it('accepts an added optional field but keeps it out of the parsed payload', () => {
    const parsed = envelopePayloadSchema.parse({ ...wireExample, traceId: 'abc' });
    expect(parsed).not.toHaveProperty('traceId');
  });

  it('signs and verifies the documented example end to end', async () => {
    const signature = await signCanonical(wireExample, signer.privateKeyJwk, signer.nodeId);
    const verified = await verifyCanonical(wireExample, signature, signer.publicKeyJwk);
    expect(verified.ok).toBe(true);
  });

  it('rejects an unsupported protocol version explicitly', () => {
    const unsupported = envelopePayloadSchema.parse({
      ...wireExample,
      protocolVersion: 'dsh.envelope/2',
    });
    expect(isSupportedProtocolVersion(unsupported.protocolVersion)).toBe(false);
  });

  it('rejects a stale envelope beyond the documented ±60s tolerance', () => {
    const payload = envelopePayloadSchema.parse(wireExample);
    const afterWindow = new Date('2026-11-16T06:02:00.001Z');
    expect(checkValidityWindow(payload, afterWindow, 60_000)).toEqual({
      ok: false,
      code: 'ENVELOPE_EXPIRED',
    });
    const insideWindow = new Date('2026-11-16T06:01:00.000Z');
    expect(checkValidityWindow(payload, insideWindow, 60_000)).toEqual({ ok: true });
  });
});
