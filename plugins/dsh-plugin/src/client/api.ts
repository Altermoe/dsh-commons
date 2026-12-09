/**
 * Host route access for the panel. Every call is relative to the page origin,
 * so the browser never learns a Commons node address and never holds a key.
 * @module
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { API } from './constants.js';
import type { ImCommand, ImCommandReceipt } from './im/commands.js';
import type { ImResourcePage } from './im/types.js';
import type {
  Failure,
  RequestState,
  StatusPayload,
  Translate,
  Transport,
  TransportResponse,
} from './types.js';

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

let transport: Transport | null = null;
let transportRevision = 0;
const PANEL_STATUS = 'status?imVersion=1';
const CACHED_PANEL_STATUS = PANEL_STATUS + '&health=cached';

/**
 * Replace the network boundary. The standalone preview installs an in-memory
 * transport before rendering; the real DSH panel never calls this and keeps
 * talking to the Host routes. Passing `null` restores `fetch`.
 */
export function setTransport(next: Transport | null): void {
  if (transport === next) return;
  transport = next;
  transportRevision++;
}

/** Capture the current transport generation before starting an asynchronous operation. */
export function transportIsCurrent(): () => boolean {
  const revision = transportRevision;
  return () => revision === transportRevision;
}

/** One Host route call; a JSON error envelope becomes an Error carrying its code. */
export async function request<T>(
  path: string,
  init?: {
    method?: string;
    body?: string;
    headers?: Record<string, string>;
    signal?: AbortSignal;
    keepalive?: boolean;
  },
): Promise<T> {
  const options = init === undefined ? {} : init;
  const body = options.body;
  const requestInit = {
    method: options.method ?? 'GET',
    body,
  };
  let response: TransportResponse;
  if (transport !== null) {
    response = await transport(
      path === PANEL_STATUS || path === CACHED_PANEL_STATUS ? 'status' : path,
      requestInit,
    );
  } else {
    const headers: Record<string, string> = {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...options.headers,
    };
    response = await fetch(API + path, {
      method: requestInit.method,
      headers,
      signal: options.signal,
      ...(options.keepalive ? { keepalive: true } : {}),
      ...(body === undefined ? {} : { body }),
    });
  }
  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }
  const payload =
    parsed !== null && typeof parsed === 'object'
      ? (parsed as { error?: { code?: string; message?: string; details?: unknown } })
      : null;
  const envelope = payload?.error;
  // Only a non-2xx response is a failure. `status` answers 200 with
  // `configured: false` plus an `error` block, and that body is data: the panel
  // can show the diagnostic alongside available services.
  if (!response.ok) {
    const failure = new Error(
      envelope?.message ?? response.statusText ?? 'request failed',
    ) as RequestError;
    failure.code = envelope?.code ?? `HTTP_${response.status}`;
    failure.details = envelope?.details;
    failure.status = response.status;
    throw failure;
  }
  return parsed as T;
}

/** Read one Host route. */
export function getJson<T>(path: string): Promise<T> {
  return request<T>(path);
}

/** A disconnected or still-starting Host may answer with an HTML page. */
export async function readPanelStatus(
  signal?: AbortSignal,
  health: 'cached' | 'fresh' = 'cached',
): Promise<StatusPayload> {
  const timeout = AbortSignal.timeout(30_000);
  const data = await request<StatusPayload | null>(
    health === 'cached' ? CACHED_PANEL_STATUS : PANEL_STATUS,
    {
      signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
    },
  );
  if (typeof data?.configured !== 'boolean')
    throw new Error('The DSH host returned an invalid Commons status.');
  const im = data.community;
  if (
    im != null &&
    (!im.me?.id ||
      !Array.isArray(im.chats) ||
      !Array.isArray(im.users) ||
      !Array.isArray(im.communities) ||
      !im.messages)
  ) {
    return {
      ...data,
      community: undefined,
      communityError: {
        code: 'IM_BACKEND_UNAVAILABLE',
        message: 'The DSH host returned an incomplete community snapshot.',
      },
    };
  }
  return data;
}

/** Post one JSON body to a Host route. */
export function postJson<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) });
}

type ImPending = { state: 'pending'; operationId: string };

export class ImOperationPending extends Error {
  readonly code = 'IM_OPERATION_PENDING';
  constructor() {
    super('The community operation is awaiting confirmation.');
  }
}

function unknownOutcome(error: unknown) {
  const status = failureOf(error).status;
  return status === undefined || status >= 500;
}

export async function submitImCommand(
  command: ImCommand & { expectedVersion?: number },
  operationId: string = crypto.randomUUID(),
  checkOnly = false,
): Promise<ImCommandReceipt> {
  const send = () =>
    request<ImCommandReceipt | ImPending>('im/command', {
      method: 'POST',
      body: JSON.stringify(command),
      headers: { 'Idempotency-Key': operationId },
    });
  let result: ImCommandReceipt | ImPending | undefined;
  if (!checkOnly) {
    try {
      result = await send();
    } catch (error) {
      if (transport !== null || !unknownOutcome(error)) throw error;
    }
  }
  if (result && 'ok' in result && result.ok === true) return result;
  if (
    result !== undefined &&
    (!result ||
      !('state' in result) ||
      result.state !== 'pending' ||
      result.operationId !== operationId)
  ) {
    throw new Error('Invalid community command response.');
  }
  let resent = false;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      const next = await postJson<ImCommandReceipt | ImPending>('im/operation', { operationId });
      if (next && 'ok' in next && next.ok === true) return next;
    } catch (error) {
      const code = failureOf(error).code;
      if (code === 'IM_NOT_FOUND' && result === undefined && !checkOnly && !resent) {
        resent = true;
        try {
          result = await send();
          if (result && 'ok' in result && result.ok === true) return result;
        } catch (retryError) {
          if (!unknownOutcome(retryError)) throw retryError;
        }
      } else if (!unknownOutcome(error)) throw error;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 750));
  }
  throw new ImOperationPending();
}

export async function readImPage<V extends ImResourcePage['view']>(
  view: V,
  ref: string,
  cursor?: string,
  q?: string,
  anchor?: string,
): Promise<Extract<ImResourcePage, { view: V }>> {
  const query = new URLSearchParams({ imVersion: '1', view, ref });
  if (cursor) query.set('cursor', cursor);
  if (q) query.set('q', q);
  if (anchor) query.set('anchor', anchor);
  const { community } = await getJson<{ community: { page: ImResourcePage } }>(`status?${query}`);
  if (community.page.view !== view || community.page.ref !== ref)
    throw new Error('Invalid community page');
  return community.page as Extract<ImResourcePage, { view: V }>;
}

export async function uploadImMedia(
  chatId: string,
  file: File,
  {
    uploadId = crypto.randomUUID(),
    isCurrent,
  }: { uploadId?: string; isCurrent?: () => boolean } = {},
): Promise<string> {
  const uploadTransport = transport;
  const uploadIsCurrent = transportIsCurrent();
  const checkTransport = () => {
    if (!uploadIsCurrent() || isCurrent?.() === false)
      throw new DOMException('Media upload was interrupted', 'AbortError');
  };
  const prefix = `im/media?chat=${encodeURIComponent(chatId)}`;
  const partPath = `${prefix}&upload=${uploadId}`;
  const type = file.type.split('/')[0];
  const kind = type === 'image' || type === 'video' || type === 'audio' ? type : 'file';
  checkTransport();
  const { partSize, partCount, ready } = await postJson<{
    partSize: number;
    partCount: number;
    ready: boolean;
  }>(prefix, {
    uploadId,
    name: file.name,
    kind,
    size: file.size,
  });
  if (!ready) {
    for (let index = 0; index < partCount; index++) {
      checkTransport();
      const path = `${partPath}&part=${index}`;
      const blob = file.slice(index * partSize, (index + 1) * partSize, file.type);
      const response = uploadTransport
        ? await uploadTransport(path, { method: 'PUT', blob })
        : await fetch(API + path, {
            method: 'PUT',
            headers: { 'content-type': 'application/octet-stream' },
            body: blob,
          });
      if (!response.ok) {
        const result = (await response.json().catch(() => undefined)) as
          | { error?: unknown }
          | undefined;
        throw (
          result?.error ??
          Object.assign(new Error('Media upload failed'), { code: 'IM_BACKEND_UNAVAILABLE' })
        );
      }
    }
  }
  checkTransport();
  const result = await postJson<{ mediaId: string }>(partPath, {});
  checkTransport();
  return result.mediaId;
}

const IDLE_REQUEST: RequestState<never> = { phase: 'idle', data: null, error: null };

export function isInitialRequest(state: RequestState<unknown>): boolean {
  return (
    state.data === null &&
    state.error === null &&
    (state.phase === 'idle' || state.phase === 'loading')
  );
}

export function isResourceUnavailable(failure: Failure): boolean {
  return (
    failure.status === 401 ||
    failure.status === 403 ||
    failure.code === 'IM_NOT_FOUND' ||
    failure.code === 'IM_FORBIDDEN' ||
    failure.code === 'IM_COMMUNITY_SIGN_IN_REQUIRED'
  );
}

/** Load one Host route, optionally retaining the last result for the same resource. */
export function useRequest<T>(
  retainData = false,
  scope?: string,
): [RequestState<T>, (task: () => Promise<T>, signal?: AbortSignal) => Promise<T | null>] {
  const [state, setState] = useState<{ scope?: string; result: RequestState<T> }>({
    scope,
    result: IDLE_REQUEST,
  });
  const settled = useRef(state);
  const activeScope = useRef(scope);
  const alive = useRef(true);
  const latest = useRef(0);
  useLayoutEffect(() => {
    activeScope.current = scope;
    return () => {
      latest.current++;
    };
  }, [scope]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = useCallback(
    async (task: () => Promise<T>, signal?: AbortSignal): Promise<T | null> => {
      if (signal?.aborted || activeScope.current !== scope) return null;
      const id = ++latest.current;
      const sameTransport = transportIsCurrent();
      const current = () => alive.current && id === latest.current && sameTransport();
      const previous =
        retainData && settled.current.scope === scope ? settled.current.result : IDLE_REQUEST;
      setState({ scope, result: { ...previous, phase: 'loading' } });
      try {
        const data = await task();
        if (!current() || signal?.aborted) return null;
        settled.current = { scope, result: { phase: 'ready', data, error: null } };
        setState(settled.current);
        return data;
      } catch (error) {
        if (current() && !signal?.aborted) {
          const failure = failureOf(error);
          settled.current = {
            scope,
            result: {
              phase: 'error',
              data: isResourceUnavailable(failure) ? null : previous.data,
              error: failure,
            },
          };
          setState(settled.current);
        }
        return null;
      } finally {
        if (signal?.aborted && current()) setState(settled.current);
      }
    },
    [retainData, scope],
  );
  return [state.scope === scope ? state.result : IDLE_REQUEST, run];
}
