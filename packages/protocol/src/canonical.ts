import { createHash } from 'node:crypto';
import canonicalize from 'canonicalize';

export class CanonicalizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CanonicalizationError';
  }
}

/**
 * RFC 8785 JSON Canonicalization Scheme.
 *
 * Signatures are always produced and verified over these exact bytes, so any
 * re-serialization that changes key order, number formatting or escaping is
 * detected as tampering.
 */
export function canonicalJson(value: unknown): string {
  assertCanonicalizable(value);
  const result = canonicalize(value as never);
  if (typeof result !== 'string') {
    throw new CanonicalizationError('value is not canonicalizable to a JSON string');
  }
  return result;
}

export function canonicalBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(canonicalJson(value));
}

export function sha256Hex(value: string | Uint8Array): string {
  return createHash('sha256')
    .update(typeof value === 'string' ? Buffer.from(value, 'utf8') : value)
    .digest('hex');
}

export function sha256Base64Url(value: string | Uint8Array): string {
  return createHash('sha256')
    .update(typeof value === 'string' ? Buffer.from(value, 'utf8') : value)
    .digest('base64url');
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= (a[i] as number) ^ (b[i] as number);
  }
  return diff === 0;
}

function assertCanonicalizable(value: unknown): void {
  if (value === undefined) {
    throw new CanonicalizationError('undefined is not valid JSON');
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new CanonicalizationError('non-finite numbers are not valid JSON');
  }
  if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') {
    throw new CanonicalizationError(`unsupported JSON value type: ${typeof value}`);
  }
}
