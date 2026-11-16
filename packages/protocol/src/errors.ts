import type { JsonValue } from './json.js';

/**
 * Stable error codes. They are part of the protocol contract: callers must
 * branch on codes, never on human readable messages.
 */
export const ERROR_CODES = [
  'BAD_REQUEST',
  'NOT_FOUND',
  'PROTOCOL_VERSION_UNSUPPORTED',
  'UNAUTHENTICATED',
  'SIGNATURE_INVALID',
  'UNKNOWN_ISSUER',
  'AUDIENCE_MISMATCH',
  'ENVELOPE_EXPIRED',
  'ENVELOPE_NOT_YET_VALID',
  'REPLAY_DETECTED',
  'FORBIDDEN',
  'NO_GRANT',
  'GRANT_REVOKED',
  'GRANT_EXPIRED',
  'SCOPE_INSUFFICIENT',
  'PEER_TRUST_INSUFFICIENT',
  'CAPABILITY_NOT_FOUND',
  'CAPABILITY_RETIRED',
  'CAPABILITY_VERSION_MISMATCH',
  'IDEMPOTENCY_CONFLICT',
  'PROVIDER_TIMEOUT',
  'PROVIDER_CANCELLED',
  'PROVIDER_ERROR',
  'PEER_UNREACHABLE',
  'CATALOG_SIGNATURE_INVALID',
  'INTERNAL_ERROR',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const ERROR_HTTP_STATUS: Readonly<Record<ErrorCode, number>> = {
  BAD_REQUEST: 400,
  NOT_FOUND: 404,
  PROTOCOL_VERSION_UNSUPPORTED: 400,
  UNAUTHENTICATED: 401,
  SIGNATURE_INVALID: 401,
  UNKNOWN_ISSUER: 401,
  AUDIENCE_MISMATCH: 401,
  ENVELOPE_EXPIRED: 401,
  ENVELOPE_NOT_YET_VALID: 401,
  REPLAY_DETECTED: 409,
  FORBIDDEN: 403,
  NO_GRANT: 403,
  GRANT_REVOKED: 403,
  GRANT_EXPIRED: 403,
  SCOPE_INSUFFICIENT: 403,
  PEER_TRUST_INSUFFICIENT: 403,
  CAPABILITY_NOT_FOUND: 404,
  CAPABILITY_RETIRED: 404,
  CAPABILITY_VERSION_MISMATCH: 409,
  IDEMPOTENCY_CONFLICT: 409,
  PROVIDER_TIMEOUT: 504,
  PROVIDER_CANCELLED: 504,
  PROVIDER_ERROR: 502,
  PEER_UNREACHABLE: 502,
  CATALOG_SIGNATURE_INVALID: 502,
  INTERNAL_ERROR: 500,
};

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value);
}

export interface ErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: JsonValue;
  };
}

/** Transport-neutral protocol error. HTTP status is derived from the code. */
export class DshError extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  readonly details?: JsonValue;

  constructor(code: ErrorCode, message: string, details?: JsonValue) {
    super(message);
    this.name = 'DshError';
    this.code = code;
    this.httpStatus = ERROR_HTTP_STATUS[code];
    this.details = details;
  }

  toBody(): ErrorBody {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details === undefined ? {} : { details: this.details }),
      },
    };
  }
}
