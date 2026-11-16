import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  generateNodeKeyPair,
  keyPairFromSeed,
  nodeIdFromPublicKey,
  publicKeyOf,
  signCanonical,
  verifyCanonical,
} from './signing.ts';

const seedA = new Uint8Array(32).fill(1);
const seedB = new Uint8Array(32).fill(2);

describe('node identity', () => {
  it('derives a stable nodeId from the RFC 7638 thumbprint', async () => {
    const pair = await keyPairFromSeed(seedA);
    const thumbprint = JSON.stringify({
      crv: pair.publicKeyJwk.crv,
      kty: pair.publicKeyJwk.kty,
      x: pair.publicKeyJwk.x,
    });
    const expected = `dsh:${createHash('sha256').update(thumbprint).digest('base64url')}`;
    expect(pair.nodeId).toBe(expected);
    expect(pair.nodeId).toMatch(/^dsh:[A-Za-z0-9_-]{43}$/);
    expect(nodeIdFromPublicKey(pair.publicKeyJwk)).toBe(pair.nodeId);
  });

  it('produces the same key pair for the same seed', async () => {
    const first = await keyPairFromSeed(seedA);
    const second = await keyPairFromSeed(seedA);
    expect(second.nodeId).toBe(first.nodeId);
    expect(second.publicKeyJwk).toEqual(first.publicKeyJwk);
  });

  it('produces different identities for different seeds', async () => {
    const a = await keyPairFromSeed(seedA);
    const b = await keyPairFromSeed(seedB);
    expect(a.nodeId).not.toBe(b.nodeId);
  });

  it('generates random identities', async () => {
    const first = await generateNodeKeyPair();
    const second = await generateNodeKeyPair();
    expect(first.nodeId).not.toBe(second.nodeId);
    expect(nodeIdFromPublicKey(first.publicKeyJwk)).toBe(first.nodeId);
  });

  it('rejects seeds of the wrong length', async () => {
    await expect(keyPairFromSeed(new Uint8Array(16))).rejects.toThrow(/32 bytes/);
  });

  it('derives the public key from the private JWK', async () => {
    const pair = await keyPairFromSeed(seedA);
    expect(publicKeyOf(pair.privateKeyJwk)).toEqual(pair.publicKeyJwk);
  });
});

describe('signing and verification', () => {
  const payload = { b: 'two', a: ['one', 3] };

  it('signs the canonical payload deterministically (Ed25519)', async () => {
    const pair = await keyPairFromSeed(seedA);
    const first = await signCanonical(payload, pair.privateKeyJwk, pair.nodeId);
    const second = await signCanonical(payload, pair.privateKeyJwk, pair.nodeId);
    expect(first).toBe(second);
    expect((await verifyCanonical(payload, first, pair.publicKeyJwk)).ok).toBe(true);
  });

  it('detects tampering with any field', async () => {
    const pair = await keyPairFromSeed(seedA);
    const signature = await signCanonical(payload, pair.privateKeyJwk, pair.nodeId);
    const tampered = { b: 'two', a: ['one', 4] };
    const result = await verifyCanonical(tampered, signature, pair.publicKeyJwk);
    expect(result).toEqual({ ok: false, reason: 'payload_mismatch' });
  });

  it('rejects a signature produced by another key', async () => {
    const a = await keyPairFromSeed(seedA);
    const b = await keyPairFromSeed(seedB);
    const signature = await signCanonical(payload, a.privateKeyJwk, a.nodeId);
    const result = await verifyCanonical(payload, signature, b.publicKeyJwk);
    expect(result).toEqual({ ok: false, reason: 'signature_invalid' });
  });

  it('rejects malformed JWS input', async () => {
    const pair = await keyPairFromSeed(seedA);
    const result = await verifyCanonical(payload, 'not-a-jws', pair.publicKeyJwk);
    expect(result).toEqual({ ok: false, reason: 'signature_invalid' });
  });

  it('is insensitive to object key order because both sides canonicalize', async () => {
    const pair = await keyPairFromSeed(seedA);
    const signature = await signCanonical({ a: 1, b: 2 }, pair.privateKeyJwk, pair.nodeId);
    const result = await verifyCanonical({ b: 2, a: 1 }, signature, pair.publicKeyJwk);
    expect(result.ok).toBe(true);
  });

  it('returns the signing key id', async () => {
    const pair = await keyPairFromSeed(seedA);
    const signature = await signCanonical(payload, pair.privateKeyJwk, pair.nodeId);
    const result = await verifyCanonical(payload, signature, pair.publicKeyJwk);
    expect(result).toEqual({ ok: true, kid: pair.nodeId });
  });
});
