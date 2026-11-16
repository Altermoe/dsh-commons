import { describe, expect, it } from 'vitest';
import { DshError, ERROR_CODES, ERROR_HTTP_STATUS, isErrorCode, type ErrorCode } from './errors.ts';

describe('error code registry', () => {
  it('assigns an HTTP status to every code', () => {
    for (const code of ERROR_CODES) {
      expect(ERROR_HTTP_STATUS[code], `missing status for ${code}`).toBeTypeOf('number');
    }
  });

  it('maps codes to non-2xx statuses only', () => {
    for (const code of ERROR_CODES) {
      const status = ERROR_HTTP_STATUS[code];
      expect(status).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThanOrEqual(599);
    }
  });

  it('contains no duplicates', () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
  });

  it('keeps statuses aligned with the security matrix', () => {
    const expected: Partial<Record<ErrorCode, number>> = {
      SIGNATURE_INVALID: 401,
      UNKNOWN_ISSUER: 401,
      ENVELOPE_EXPIRED: 401,
      ENVELOPE_NOT_YET_VALID: 401,
      AUDIENCE_MISMATCH: 401,
      REPLAY_DETECTED: 409,
      NO_GRANT: 403,
      GRANT_REVOKED: 403,
      GRANT_EXPIRED: 403,
      SCOPE_INSUFFICIENT: 403,
      PEER_TRUST_INSUFFICIENT: 403,
      CAPABILITY_NOT_FOUND: 404,
      CAPABILITY_RETIRED: 404,
      CAPABILITY_VERSION_MISMATCH: 409,
      PROVIDER_TIMEOUT: 504,
      PROTOCOL_VERSION_UNSUPPORTED: 400,
    };
    for (const [code, status] of Object.entries(expected)) {
      expect(ERROR_HTTP_STATUS[code as ErrorCode]).toBe(status);
    }
  });

  it('recognises known codes', () => {
    expect(isErrorCode('REPLAY_DETECTED')).toBe(true);
    expect(isErrorCode('NOT_A_CODE')).toBe(false);
    expect(isErrorCode(42)).toBe(false);
  });
});

describe('DshError', () => {
  it('derives the HTTP status from the code', () => {
    const error = new DshError('PROVIDER_TIMEOUT', 'too slow');
    expect(error.httpStatus).toBe(504);
    expect(error.code).toBe('PROVIDER_TIMEOUT');
    expect(error).toBeInstanceOf(Error);
  });

  it('serialises to the protocol error body', () => {
    const error = new DshError('SCOPE_INSUFFICIENT', 'missing scopes', { missingScopes: ['a.b'] });
    expect(error.toBody()).toEqual({
      error: {
        code: 'SCOPE_INSUFFICIENT',
        message: 'missing scopes',
        details: { missingScopes: ['a.b'] },
      },
    });
  });

  it('omits details when none are provided', () => {
    expect(new DshError('BAD_REQUEST', 'nope').toBody()).toEqual({
      error: { code: 'BAD_REQUEST', message: 'nope' },
    });
  });
});
