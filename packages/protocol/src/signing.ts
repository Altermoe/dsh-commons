import { createPrivateKey, createPublicKey } from 'node:crypto';
import { compactVerify, CompactSign, exportJWK, generateKeyPair, importJWK, type JWK } from 'jose';
import { z } from 'zod';
import { canonicalBytes, canonicalJson, constantTimeEqual, sha256Base64Url } from './canonical.js';

export const NODE_ID_PREFIX = 'dsh:';
export const NODE_ID_PATTERN = /^dsh:[A-Za-z0-9_-]{43}$/;
export const nodeIdSchema = z.string().regex(NODE_ID_PATTERN, 'must be a dsh node id');

export const ed25519PublicJwkSchema = z.object({
  kty: z.literal('OKP'),
  crv: z.literal('Ed25519'),
  x: z.string().min(1),
  kid: z.string().min(1).max(64).optional(),
});

export const ed25519PrivateJwkSchema = ed25519PublicJwkSchema.extend({
  d: z.string().min(1),
});

export type Ed25519PublicJwk = z.infer<typeof ed25519PublicJwkSchema>;
export type Ed25519PrivateJwk = z.infer<typeof ed25519PrivateJwkSchema>;

export interface NodeKeyPair {
  nodeId: string;
  publicKeyJwk: Ed25519PublicJwk;
  privateKeyJwk: Ed25519PrivateJwk;
}

export type VerifyResult =
  | { ok: true; kid?: string }
  | { ok: false; reason: 'signature_invalid' | 'payload_mismatch' | 'malformed_jws' };

const JWS_TYP = 'dsh-envelope+jws';

/**
 * nodeId is the SHA-256 digest of the RFC 7638 JWK thumbprint
 * (`{"crv":..,"kty":..,"x":..}`), encoded as base64url.
 * The same key always yields the same nodeId; a different key never does.
 */
export function nodeIdFromPublicKey(publicKeyJwk: Ed25519PublicJwk): string {
  const parsed = ed25519PublicJwkSchema.parse(publicKeyJwk);
  const thumbprint = canonicalJson({ crv: parsed.crv, kty: parsed.kty, x: parsed.x });
  return `${NODE_ID_PREFIX}${sha256Base64Url(thumbprint)}`;
}

export async function generateNodeKeyPair(): Promise<NodeKeyPair> {
  const { privateKey, publicKey } = await generateKeyPair('EdDSA', {
    crv: 'Ed25519',
    extractable: true,
  });
  const privateJwk = (await exportJWK(privateKey)) as JWK;
  const publicJwk = (await exportJWK(publicKey)) as JWK;
  return buildKeyPair(privateJwk as Ed25519PrivateJwk, publicJwk as Ed25519PublicJwk);
}

/**
 * Deterministic Ed25519 key pair from a 32-byte seed (PKCS#8 wrapping).
 * Used by fixtures and tests only.
 */
export async function keyPairFromSeed(seed: Uint8Array): Promise<NodeKeyPair> {
  if (seed.length !== 32) throw new Error('Ed25519 seeds must be exactly 32 bytes');
  const pkcs8 = Buffer.concat([
    Buffer.from('302e020100300506032b657004220420', 'hex'),
    Buffer.from(seed),
  ]);
  const privateKey = createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
  const publicKey = createPublicKey(privateKey);
  const privateJwk = privateKey.export({ format: 'jwk' }) as Ed25519PrivateJwk;
  const publicJwk = publicKey.export({ format: 'jwk' }) as Ed25519PublicJwk;
  return buildKeyPair(privateJwk, publicJwk);
}

export function publicKeyOf(privateKeyJwk: Ed25519PrivateJwk): Ed25519PublicJwk {
  const parsed = ed25519PrivateJwkSchema.parse(privateKeyJwk);
  const key = createPrivateKey({ key: parsed, format: 'jwk' });
  const publicJwk = createPublicKey(key).export({ format: 'jwk' }) as Ed25519PublicJwk;
  return ed25519PublicJwkSchema.parse(publicJwk);
}

/** Signs the RFC 8785 canonical form of `value` as a compact JWS (EdDSA). */
export async function signCanonical(
  value: unknown,
  privateKeyJwk: Ed25519PrivateJwk,
  kid?: string,
): Promise<string> {
  const parsed = ed25519PrivateJwkSchema.parse(privateKeyJwk);
  const key = await importJWK(parsed, 'EdDSA');
  return new CompactSign(canonicalBytes(value))
    .setProtectedHeader({ alg: 'EdDSA', typ: JWS_TYP, ...(kid === undefined ? {} : { kid }) })
    .sign(key);
}

/**
 * Verifies that `jws` is a valid signature over the canonical form of exactly
 * this `value`. Byte equality between the signed payload and the canonical
 * form catches non-canonical encodings and any field tampering.
 */
export async function verifyCanonical(
  value: unknown,
  jws: string,
  publicKeyJwk: Ed25519PublicJwk,
): Promise<VerifyResult> {
  const parsed = ed25519PublicJwkSchema.parse(publicKeyJwk);
  const key = await importJWK(parsed, 'EdDSA');
  let signedPayload: Uint8Array;
  let kid: string | undefined;
  try {
    const result = await compactVerify(jws, key);
    if (result.protectedHeader.alg !== 'EdDSA') {
      return { ok: false, reason: 'signature_invalid' };
    }
    signedPayload = result.payload;
    kid = typeof result.protectedHeader.kid === 'string' ? result.protectedHeader.kid : undefined;
  } catch {
    return { ok: false, reason: 'signature_invalid' };
  }
  let expected: Uint8Array;
  try {
    expected = canonicalBytes(value);
  } catch {
    return { ok: false, reason: 'payload_mismatch' };
  }
  if (!constantTimeEqual(signedPayload, expected)) {
    return { ok: false, reason: 'payload_mismatch' };
  }
  return kid === undefined ? { ok: true } : { ok: true, kid };
}

function buildKeyPair(
  privateKeyJwk: Ed25519PrivateJwk,
  publicKeyJwk: Ed25519PublicJwk,
): NodeKeyPair {
  const priv = ed25519PrivateJwkSchema.parse(privateKeyJwk);
  const pub = ed25519PublicJwkSchema.parse(publicKeyJwk);
  return {
    nodeId: nodeIdFromPublicKey(pub),
    publicKeyJwk: pub,
    privateKeyJwk: priv,
  };
}
