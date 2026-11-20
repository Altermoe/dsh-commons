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
        'INTERNAL_ERROR',
        'NOT_FOUND',
        'NO_GRANT',
        'PEER_TRUST_INSUFFICIENT',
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
