import { describe, expect, it } from 'vitest';
import {
  checkValidityWindow,
  envelopePayloadSchema,
  envelopeRequestHash,
  type EnvelopePayload,
} from './envelope.ts';
import { PROTOCOL_VERSION } from './version.ts';

const now = new Date('2026-11-16T12:00:00.000Z');

export function validPayload(overrides: Partial<EnvelopePayload> = {}): EnvelopePayload {
  return {
    protocolVersion: PROTOCOL_VERSION,
    requestId: '3f1c2b9e-6d4a-4b0f-8c39-0f9b1c2d3e4f',
    issuer: `dsh:${'a'.repeat(43)}`,
    audience: `dsh:${'b'.repeat(43)}`,
    capability: { id: 'echo.echo', version: '1.0.0' },
    subject: 'user:alice',
    scopes: ['echo.read'],
    issuedAt: '2026-11-16T11:59:30.000Z',
    expiresAt: '2026-11-16T12:00:30.000Z',
    nonce: '5b2e4c1a-9f3d-4e6b-8a71-2c4d5e6f7a8b',
    input: { hello: 'world' },
    ...overrides,
  };
}

describe('envelopePayloadSchema', () => {
  it('accepts a well formed payload', () => {
    expect(envelopePayloadSchema.parse(validPayload()).capability.id).toBe('echo.echo');
  });

  it('rejects a non-uuid requestId', () => {
    expect(envelopePayloadSchema.safeParse(validPayload({ requestId: 'not-a-uuid' })).success).toBe(
      false,
    );
  });

  it('rejects a non-dsh issuer', () => {
    expect(envelopePayloadSchema.safeParse(validPayload({ issuer: 'node-1' })).success).toBe(false);
  });

  it('rejects expiresAt that is not after issuedAt', () => {
    expect(
      envelopePayloadSchema.safeParse(
        validPayload({
          issuedAt: '2026-11-16T12:00:30.000Z',
          expiresAt: '2026-11-16T12:00:00.000Z',
        }),
      ).success,
    ).toBe(false);
  });

  it('rejects non-JSON input', () => {
    expect(
      envelopePayloadSchema.safeParse(validPayload({ input: Number.NaN as never })).success,
    ).toBe(false);
  });

  it('tolerates and strips unknown fields', () => {
    const parsed = envelopePayloadSchema.parse({ ...validPayload(), unexpected: true });
    expect(parsed).not.toHaveProperty('unexpected');
  });

  it('rejects a too-short nonce', () => {
    expect(envelopePayloadSchema.safeParse(validPayload({ nonce: 'short' })).success).toBe(false);
  });
});

describe('checkValidityWindow', () => {
  const skewMs = 60_000;

  it('accepts a fresh envelope', () => {
    expect(checkValidityWindow(validPayload(), now, skewMs)).toEqual({ ok: true });
  });

  it('accepts an envelope that expired within the skew tolerance', () => {
    expect(
      checkValidityWindow(validPayload({ expiresAt: '2026-11-16T11:59:00.000Z' }), now, skewMs),
    ).toEqual({ ok: true });
  });

  it('rejects an envelope older than the skew tolerance', () => {
    expect(
      checkValidityWindow(validPayload({ expiresAt: '2026-11-16T11:58:59.000Z' }), now, skewMs),
    ).toEqual({ ok: false, code: 'ENVELOPE_EXPIRED' });
  });

  it('accepts a slightly future issuedAt', () => {
    expect(
      checkValidityWindow(validPayload({ issuedAt: '2026-11-16T12:01:00.000Z' }), now, skewMs),
    ).toEqual({ ok: true });
  });

  it('rejects an issuedAt beyond the skew tolerance', () => {
    expect(
      checkValidityWindow(validPayload({ issuedAt: '2026-11-16T12:01:00.001Z' }), now, skewMs),
    ).toEqual({ ok: false, code: 'ENVELOPE_NOT_YET_VALID' });
  });
});

describe('envelopeRequestHash', () => {
  it('is stable for the same payload', () => {
    expect(envelopeRequestHash(validPayload())).toBe(envelopeRequestHash(validPayload()));
  });

  it('changes when the input changes', () => {
    expect(envelopeRequestHash(validPayload())).not.toBe(
      envelopeRequestHash(validPayload({ input: { hello: 'mallory' } })),
    );
  });

  it('changes when the subject changes', () => {
    expect(envelopeRequestHash(validPayload())).not.toBe(
      envelopeRequestHash(validPayload({ subject: 'user:bob' })),
    );
  });
});
