import { DshError, ERROR_HTTP_STATUS, isErrorCode, type JsonValue } from '@dsh-commons/protocol';

/**
 * Stable local error codes of the DSH plugin layer. Protocol errors keep their
 * own codes and are never rewrapped; these describe failures that only exist
 * between the DSH plugin, its configuration, and the local node.
 */
export const LOCAL_ERROR_CODES = [
  'COMMONS_PLUGIN_CONFIG_INVALID',
  'COMMONS_PLUGIN_SETTINGS_CONFLICT',
  'COMMONS_PLUGIN_SETTINGS_UNAVAILABLE',
  'COMMONS_PLUGIN_NOT_CONFIGURED',
  'COMMONS_PLUGIN_KEY_UNAVAILABLE',
  'COMMONS_PLUGIN_ADMIN_DISABLED',
  'COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE',
  'COMMONS_PLUGIN_UNKNOWN_NODE',
  'COMMONS_PLUGIN_LOCAL_NOT_INVOCABLE',
  'COMMONS_PLUGIN_SESSION_NOT_LIVE',
  'COMMONS_PLUGIN_TOOL_UNKNOWN',
  'COMMONS_PLUGIN_PANEL_UNAVAILABLE',
] as const;

export type LocalErrorCode = (typeof LOCAL_ERROR_CODES)[number];

/** HTTP status of every local code, mirroring the protocol error table. */
export const LOCAL_ERROR_HTTP_STATUS: Readonly<Record<LocalErrorCode, number>> = {
  COMMONS_PLUGIN_CONFIG_INVALID: 500,
  COMMONS_PLUGIN_SETTINGS_CONFLICT: 409,
  COMMONS_PLUGIN_SETTINGS_UNAVAILABLE: 503,
  COMMONS_PLUGIN_NOT_CONFIGURED: 503,
  COMMONS_PLUGIN_KEY_UNAVAILABLE: 500,
  COMMONS_PLUGIN_ADMIN_DISABLED: 403,
  COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE: 503,
  COMMONS_PLUGIN_UNKNOWN_NODE: 404,
  COMMONS_PLUGIN_LOCAL_NOT_INVOCABLE: 400,
  COMMONS_PLUGIN_SESSION_NOT_LIVE: 409,
  COMMONS_PLUGIN_TOOL_UNKNOWN: 404,
  COMMONS_PLUGIN_PANEL_UNAVAILABLE: 503,
};

/** Error body shared with the node server's error envelope. */
export interface PluginErrorBody {
  error: {
    code: string;
    message: string;
    details?: JsonValue;
  };
}

/** A stable local error with an HTTP status. */
export class CommonsPluginError extends Error {
  readonly code: LocalErrorCode;
  readonly httpStatus: number;
  readonly details?: JsonValue;

  constructor(code: LocalErrorCode, message: string, details?: JsonValue) {
    super(message);
    this.name = 'CommonsPluginError';
    this.code = code;
    this.httpStatus = LOCAL_ERROR_HTTP_STATUS[code];
    this.details = details;
  }

  toBody(): PluginErrorBody {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details === undefined ? {} : { details: this.details }),
      },
    };
  }
}

/** Whether an unknown value is a local plugin error. */
export function isCommonsPluginError(error: unknown): error is CommonsPluginError {
  return error instanceof CommonsPluginError;
}

/** Normalize any thrown value into the plugin error envelope and status. */
export function normalizePluginError(error: unknown): { status: number; body: PluginErrorBody } {
  if (error instanceof CommonsPluginError) {
    return { status: error.httpStatus, body: error.toBody() };
  }
  if (error instanceof DshError) {
    return { status: error.httpStatus, body: error.toBody() };
  }
  const record = (typeof error === 'object' && error !== null ? error : undefined) as
    | { code?: unknown; message?: unknown; details?: unknown }
    | undefined;
  const code = record?.code;
  if (isErrorCode(code)) {
    const message =
      error instanceof Error
        ? error.message
        : typeof record?.message === 'string'
          ? record.message
          : String(error);
    const details = jsonDetails(record?.details);
    return {
      status: ERROR_HTTP_STATUS[code],
      body: { error: { code, message, ...(details === undefined ? {} : { details }) } },
    };
  }
  return {
    status: 500,
    body: {
      error: {
        code: 'INTERNAL_ERROR',
        message: error instanceof Error ? error.message : 'unexpected plugin failure',
      },
    },
  };
}

/** Keep a thrown value's `details` only when it survives the JSON boundary. */
function jsonDetails(value: unknown): JsonValue | undefined {
  if (value === undefined) return undefined;
  try {
    const serialized = JSON.stringify(value);
    if (typeof serialized !== 'string') return undefined;
    return JSON.parse(serialized) as JsonValue;
  } catch {
    return undefined;
  }
}

/** Build a JSON response for any thrown value. */
export function errorResponse(error: unknown): Response {
  const { status, body } = normalizePluginError(error);
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
