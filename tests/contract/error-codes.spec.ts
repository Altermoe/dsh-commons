import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ERROR_CODES, ERROR_HTTP_STATUS } from '@dsh-commons/protocol';

const DOC_PATH = resolve(import.meta.dirname, '../../docs/reference/compatibility.md');

describe('error code contract', () => {
  it('keeps the published code list stable', () => {
    expect([...ERROR_CODES].sort()).toEqual(
      [
        'AUDIENCE_MISMATCH',
        'BAD_REQUEST',
        'CAPABILITY_NOT_FOUND',
        'CAPABILITY_RETIRED',
        'CAPABILITY_VERSION_MISMATCH',
        'CATALOG_SIGNATURE_INVALID',
        'ENVELOPE_EXPIRED',
        'ENVELOPE_NOT_YET_VALID',
        'FORBIDDEN',
        'GRANT_EXPIRED',
        'GRANT_REVOKED',
        'IDEMPOTENCY_CONFLICT',
        'IM_AUTH_EXPIRED',
        'IM_AUTH_PENDING',
        'IM_BACKEND_UNAVAILABLE',
        'IM_COMMUNITY_SIGN_IN_REQUIRED',
        'IM_COMMUNITY_NOT_LISTED',
        'IM_COMMUNITY_OFFLINE',
        'IM_COMMUNITY_UNVERIFIED',
        'IM_CONFLICT',
        'IM_FEATURE_UNAVAILABLE',
        'IM_FORBIDDEN',
        'IM_INVALID_INPUT',
        'IM_INVITE_EXHAUSTED',
        'IM_INVITE_EXPIRED',
        'IM_INVITE_INVALID',
        'IM_INVITE_REQUIRED',
        'IM_INVITE_REVOKED',
        'IM_MEDIA_RANGE_INVALID',
        'IM_MEDIA_TOO_LARGE',
        'IM_MEDIA_TYPE_UNSUPPORTED',
        'IM_NOT_FOUND',
        'IM_OPERATOR_REQUIRED',
        'IM_RATE_LIMITED',
        'IM_ROOM_ARCHIVED',
        'IM_SLOWMODE',
        'IM_SOURCE_INVALID',
        'IM_SOURCE_UNREACHABLE',
        'IM_SOURCE_VERSION_UNSUPPORTED',
        'INTERNAL_ERROR',
        'INVOCATION_RATE_LIMITED',
        'NODE_ROOT_ALREADY_CLAIMED',
        'NODE_ROOT_CLAIM_UNAVAILABLE',
        'NODE_SETTINGS_CONFLICT',
        'NOT_FOUND',
        'NO_GRANT',
        'PEER_TRUST_INSUFFICIENT',
        'PEER_OUTBOUND_DENIED',
        'PEER_UNREACHABLE',
        'PROTOCOL_VERSION_UNSUPPORTED',
        'PROVIDER_CANCELLED',
        'PROVIDER_ERROR',
        'PROVIDER_TIMEOUT',
        'REPLAY_DETECTED',
        'SCOPE_INSUFFICIENT',
        'SIGNATURE_INVALID',
        'UNAUTHENTICATED',
        'UNKNOWN_ISSUER',
      ].sort(),
    );
  });

  it('documents every code in docs/reference/compatibility.md', () => {
    const doc = readFileSync(DOC_PATH, 'utf8');
    for (const code of ERROR_CODES) {
      expect(doc, `missing documentation for ${code}`).toContain(`\`${code}\``);
    }
  });

  it('documents the HTTP status of every code', () => {
    const doc = readFileSync(DOC_PATH, 'utf8');
    for (const code of ERROR_CODES) {
      const pattern = new RegExp(
        `\\|\\s*\\\`${code}\\\`\\s*\\|\\s*${ERROR_HTTP_STATUS[code]}\\s*\\|`,
      );
      expect(pattern.test(doc), `missing status row for ${code}`).toBe(true);
    }
  });
});
