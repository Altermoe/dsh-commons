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
  'INVOCATION_RATE_LIMITED',
  'PROVIDER_CANCELLED',
  'PROVIDER_ERROR',
  'PEER_UNREACHABLE',
  'PEER_OUTBOUND_DENIED',
  'CATALOG_SIGNATURE_INVALID',
  'IM_COMMUNITY_SIGN_IN_REQUIRED',
  'IM_OPERATOR_REQUIRED',
  'IM_FORBIDDEN',
  'IM_NOT_FOUND',
  'IM_INVALID_INPUT',
  'IM_CONFLICT',
  'IM_ROOM_ARCHIVED',
  'IM_SLOWMODE',
  'IM_INVITE_REQUIRED',
  'IM_INVITE_INVALID',
  'IM_INVITE_EXPIRED',
  'IM_INVITE_REVOKED',
  'IM_INVITE_EXHAUSTED',
  'IM_FEATURE_UNAVAILABLE',
  'IM_BACKEND_UNAVAILABLE',
  'IM_AUTH_PENDING',
  'IM_AUTH_EXPIRED',
  'IM_RATE_LIMITED',
  'IM_MEDIA_TOO_LARGE',
  'IM_MEDIA_TYPE_UNSUPPORTED',
  'IM_MEDIA_RANGE_INVALID',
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
  INVOCATION_RATE_LIMITED: 429,
  PROVIDER_CANCELLED: 504,
  PROVIDER_ERROR: 502,
  PEER_UNREACHABLE: 502,
  PEER_OUTBOUND_DENIED: 403,
  CATALOG_SIGNATURE_INVALID: 502,
  IM_COMMUNITY_SIGN_IN_REQUIRED: 401,
  IM_OPERATOR_REQUIRED: 403,
  IM_FORBIDDEN: 403,
  IM_NOT_FOUND: 404,
  IM_INVALID_INPUT: 400,
  IM_CONFLICT: 409,
  IM_ROOM_ARCHIVED: 409,
  IM_SLOWMODE: 429,
  IM_INVITE_REQUIRED: 403,
  IM_INVITE_INVALID: 404,
  IM_INVITE_EXPIRED: 410,
  IM_INVITE_REVOKED: 410,
  IM_INVITE_EXHAUSTED: 409,
  IM_FEATURE_UNAVAILABLE: 409,
  IM_BACKEND_UNAVAILABLE: 503,
  IM_AUTH_PENDING: 428,
  IM_AUTH_EXPIRED: 410,
  IM_RATE_LIMITED: 429,
  IM_MEDIA_TOO_LARGE: 413,
  IM_MEDIA_TYPE_UNSUPPORTED: 415,
  IM_MEDIA_RANGE_INVALID: 416,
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
