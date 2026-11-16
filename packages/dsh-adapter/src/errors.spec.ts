import { DshError } from '@dsh-commons/protocol';
import { describe, expect, it } from 'vitest';
import { ConfigError } from './config.js';
import {
  CommonsPluginError,
  LOCAL_ERROR_CODES,
  LOCAL_ERROR_HTTP_STATUS,
  errorResponse,
  isCommonsPluginError,
  normalizePluginError,
} from './errors.js';

describe('local error codes', () => {
  it('are unique and have an HTTP status', () => {
    expect(new Set(LOCAL_ERROR_CODES).size).toBe(LOCAL_ERROR_CODES.length);
    for (const code of LOCAL_ERROR_CODES) {
      expect(LOCAL_ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
      expect(LOCAL_ERROR_HTTP_STATUS[code]).toBeLessThanOrEqual(599);
    }
  });

  it('carry the plugin prefix so they cannot collide with protocol codes', () => {
    for (const code of LOCAL_ERROR_CODES) expect(code).toMatch(/^COMMONS_PLUGIN_/);
  });
});

describe('CommonsPluginError', () => {
  it('derives its HTTP status and body from the code', () => {
    const error = new CommonsPluginError('COMMONS_PLUGIN_ADMIN_DISABLED', 'no token', {
      tokenKey: 'DSH_COMMONS_ADMIN_TOKEN',
    });
    expect(error.name).toBe('CommonsPluginError');
    expect(error.httpStatus).toBe(403);
    expect(error.toBody()).toEqual({
      error: {
        code: 'COMMONS_PLUGIN_ADMIN_DISABLED',
        message: 'no token',
        details: { tokenKey: 'DSH_COMMONS_ADMIN_TOKEN' },
      },
    });
  });

  it('omits empty details', () => {
    const error = new CommonsPluginError('COMMONS_PLUGIN_TOOL_UNKNOWN', 'missing');
    expect(error.toBody()).toEqual({
      error: { code: 'COMMONS_PLUGIN_TOOL_UNKNOWN', message: 'missing' },
    });
  });

  it('is detectable structurally', () => {
    expect(isCommonsPluginError(new CommonsPluginError('COMMONS_PLUGIN_TOOL_UNKNOWN', 'x'))).toBe(
      true,
    );
    expect(isCommonsPluginError(new Error('x'))).toBe(false);
  });
});

describe('normalizePluginError', () => {
  it('keeps local codes and statuses unchanged', () => {
    const error = new CommonsPluginError('COMMONS_PLUGIN_UNKNOWN_NODE', 'unknown', {
      configuredNodes: ['local'],
    });
    expect(normalizePluginError(error)).toEqual({
      status: 404,
      body: {
        error: {
          code: 'COMMONS_PLUGIN_UNKNOWN_NODE',
          message: 'unknown',
          details: { configuredNodes: ['local'] },
        },
      },
    });
  });

  it('keeps protocol codes and statuses unchanged', () => {
    const normalized = normalizePluginError(new DshError('NO_GRANT', 'no grant', { a: 1 }));
    expect(normalized.status).toBe(403);
    expect(normalized.body.error).toEqual({
      code: 'NO_GRANT',
      message: 'no grant',
      details: { a: 1 },
    });
  });

  it('preserves details on plain protocol-coded error shapes', () => {
    const normalized = normalizePluginError({
      code: 'BAD_REQUEST',
      message: 'invalid body',
      details: { issues: [{ path: 'input', message: 'required' }] },
    });
    expect(normalized.status).toBe(400);
    expect(normalized.body.error).toEqual({
      code: 'BAD_REQUEST',
      message: 'invalid body',
      details: { issues: [{ path: 'input', message: 'required' }] },
    });
  });

  it('drops details that do not survive the JSON boundary', () => {
    const circular: Record<string, unknown> = {};
    circular['self'] = circular;
    const normalized = normalizePluginError({
      code: 'PROVIDER_ERROR',
      message: 'failed',
      details: circular,
    });
    expect(normalized.body.error).toEqual({ code: 'PROVIDER_ERROR', message: 'failed' });
  });

  it('maps errors carrying a known code but no DshError instance', () => {
    const normalized = normalizePluginError(
      Object.assign(new Error('expired'), { code: 'ENVELOPE_EXPIRED' }),
    );
    expect(normalized).toEqual({
      status: 401,
      body: { error: { code: 'ENVELOPE_EXPIRED', message: 'expired' } },
    });
  });

  it('falls back to INTERNAL_ERROR for unknown failures', () => {
    expect(normalizePluginError(new Error('boom'))).toEqual({
      status: 500,
      body: { error: { code: 'INTERNAL_ERROR', message: 'boom' } },
    });
    expect(normalizePluginError('boom')).toEqual({
      status: 500,
      body: { error: { code: 'INTERNAL_ERROR', message: 'unexpected plugin failure' } },
    });
    expect(normalizePluginError(undefined)).toEqual({
      status: 500,
      body: { error: { code: 'INTERNAL_ERROR', message: 'unexpected plugin failure' } },
    });
  });

  it('normalizes a ConfigError as its local code', () => {
    const error = new ConfigError('COMMONS_PLUGIN_CONFIG_INVALID', 'bad config', ['node: bad']);
    expect(normalizePluginError(error)).toMatchObject({
      status: 500,
      body: {
        error: {
          code: 'COMMONS_PLUGIN_CONFIG_INVALID',
          details: { issues: ['node: bad'] },
        },
      },
    });
  });
});

describe('errorResponse', () => {
  it('builds a JSON response with the normalized status and body', async () => {
    const response = errorResponse(new DshError('NO_GRANT', 'no grant'));
    expect(response.status).toBe(403);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(await response.json()).toEqual({
      error: { code: 'NO_GRANT', message: 'no grant' },
    });
  });
});
