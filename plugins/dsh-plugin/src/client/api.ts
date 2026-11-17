/**
 * Host route access for the panel. Every call is relative to the page origin,
 * so the browser never learns a Commons node address and never holds a key.
 * @module
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { API } from './constants.js';
import type { Failure, RequestState, Translate } from './types.js';

/** Error thrown by {@link request}; carries the Host error code for branching. */
interface RequestError extends Error {
  code: string;
  details?: unknown;
  status?: number;
}

/** Best-effort text for an unknown value: strings pass through, objects get JSON. */
function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (typeof value === 'symbol') return value.description ?? 'symbol';
  try {
    return JSON.stringify(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

/** Normalize any thrown or received failure into the Host error envelope shape. */
export function failureOf(error: unknown): Failure {
  if (error !== null && typeof error === 'object') {
    const record = error as {
      code?: unknown;
      message?: unknown;
      details?: unknown;
      status?: unknown;
    };
    return {
      code: typeof record.code === 'string' ? record.code : 'REQUEST_FAILED',
      message: typeof record.message === 'string' ? record.message : textOf(error),
      details: record.details,
      status: typeof record.status === 'number' ? record.status : undefined,
    };
  }
  return { code: 'REQUEST_FAILED', message: textOf(error), details: undefined, status: undefined };
}

/** Build the local invalid-JSON failure used by the input forms. */
export function invalidJson(t: Translate): Failure {
  return {
    code: 'INVALID_JSON',
    message: t('The input is not valid JSON.'),
    details: undefined,
    status: undefined,
  };
}

/** Shorten one line of remote text; the full value stays in the element's title. */
export function cut(value: unknown, max: number): string {
  const text = textOf(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Pretty-print JSON, falling back to text for values JSON cannot represent. */
export function jsonText(value: unknown): string {
  if (value === undefined || value === null) return '';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return textOf(value);
  }
}

/** One Host route call; a JSON error envelope becomes an Error carrying its code. */
export async function request<T>(
  path: string,
  init?: { method?: string; body?: string },
): Promise<T> {
  const options = init === undefined ? {} : init;
  const body = options.body;
  const headers: Record<string, string> = {
    accept: 'application/json',
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  };
  const response = await fetch(API + path, {
    method: options.method ?? 'GET',
    headers,
    ...(body === undefined ? {} : { body }),
  });
  let payload: { error?: { code?: string; message?: string; details?: unknown } } | null = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  const envelope = payload !== null && typeof payload === 'object' ? payload.error : undefined;
  if (!response.ok || envelope !== undefined) {
    const failure = new Error(
      envelope?.message ?? response.statusText ?? 'request failed',
    ) as RequestError;
    failure.code = envelope?.code ?? `HTTP_${response.status}`;
    failure.details = envelope?.details;
    failure.status = response.status;
    throw failure;
  }
  return payload as T;
}

/** Read one Host route. */
export function getJson<T>(path: string): Promise<T> {
  return request<T>(path);
}

/** Post one JSON body to a Host route. */
export function postJson<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) });
}

/** Load one Host route and expose its loading/ready/error phase. */
export function useRequest<T>(): [RequestState<T>, (task: () => Promise<T>) => Promise<T | null>] {
  const [state, setState] = useState<RequestState<T>>({ phase: 'idle', data: null, error: null });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = useCallback(async (task: () => Promise<T>): Promise<T | null> => {
    setState({ phase: 'loading', data: null, error: null });
    try {
      const data = await task();
      if (alive.current) setState({ phase: 'ready', data, error: null });
      return data;
    } catch (error) {
      if (alive.current) setState({ phase: 'error', data: null, error: failureOf(error) });
      return null;
    }
  }, []);
  return [state, run];
}
