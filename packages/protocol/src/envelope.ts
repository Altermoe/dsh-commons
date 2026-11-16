import { z } from 'zod';
import { canonicalJson, sha256Hex } from './canonical.js';
import { jsonValueSchema } from './json.js';
import {
  capabilityIdSchema,
  capabilityVersionSchema,
  scopeSchema,
  subjectSchema,
} from './manifest.js';
import { nodeIdSchema } from './signing.js';

export const envelopePayloadSchema = z
  .object({
    protocolVersion: z.string().min(1).max(64),
    requestId: z.uuid(),
    issuer: nodeIdSchema,
    audience: nodeIdSchema,
    capability: z.object({
      id: capabilityIdSchema,
      version: capabilityVersionSchema,
    }),
    subject: subjectSchema,
    scopes: z.array(scopeSchema).max(32),
    issuedAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    nonce: z.string().min(16).max(128),
    idempotencyKey: z.string().min(8).max(128).optional(),
    input: jsonValueSchema,
  })
  .refine((value) => Date.parse(value.expiresAt) > Date.parse(value.issuedAt), {
    message: 'expiresAt must be after issuedAt',
    path: ['expiresAt'],
  });

export type EnvelopePayload = z.infer<typeof envelopePayloadSchema>;

export const invocationEnvelopeSchema = z.object({
  payload: envelopePayloadSchema,
  signature: z.string().min(16).max(8192),
});

export type InvocationEnvelope = z.infer<typeof invocationEnvelopeSchema>;

/** Stable fingerprint of the signed request, stored in audit records. */
export function envelopeRequestHash(payload: EnvelopePayload): string {
  return sha256Hex(canonicalJson(payload));
}

export type ValidityWindowFailure = 'ENVELOPE_EXPIRED' | 'ENVELOPE_NOT_YET_VALID';

/**
 * Clock-skew tolerant freshness check. A request is accepted while
 * `now - skew <= expiresAt` and `issuedAt <= now + skew`.
 */
export function checkValidityWindow(
  payload: Pick<EnvelopePayload, 'issuedAt' | 'expiresAt'>,
  now: Date,
  skewMs: number,
): { ok: true } | { ok: false; code: ValidityWindowFailure } {
  const issuedAt = Date.parse(payload.issuedAt);
  const expiresAt = Date.parse(payload.expiresAt);
  const nowMs = now.getTime();
  if (Number.isNaN(issuedAt) || Number.isNaN(expiresAt)) {
    return { ok: false, code: 'ENVELOPE_NOT_YET_VALID' };
  }
  if (nowMs - skewMs > expiresAt) return { ok: false, code: 'ENVELOPE_EXPIRED' };
  if (issuedAt - skewMs > nowMs) return { ok: false, code: 'ENVELOPE_NOT_YET_VALID' };
  return { ok: true };
}
