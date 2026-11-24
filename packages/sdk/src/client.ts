import {
  DshError,
  envelopePayloadSchema,
  nodeDescriptorSchema,
  PROTOCOL_VERSION,
  signCanonical,
  readVerifiedCatalog,
  type CatalogVerification,
  type Ed25519PrivateJwk,
  type Ed25519PublicJwk,
  type EnvelopePayload,
  type InvocationEnvelope,
  type JsonValue,
  type NodeDescriptor,
} from '@dsh-commons/protocol';
import { randomUUID } from 'node:crypto';

export interface DshClientOptions {
  nodeId: string;
  privateKeyJwk: Ed25519PrivateJwk;
  /** The node this client calls. */
  audience: { nodeId: string; endpoint: string };
  envelopeTtlSeconds?: number;
  timeoutMs?: number;
  /** Upper bound of attempts; retries only happen for idempotent calls. */
  maxAttempts?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  requestIdFactory?: () => string;
  nonceFactory?: () => string;
  sleepImpl?: (ms: number) => Promise<void>;
}

export interface InvokeInput {
  capability: { id: string; version: string };
  subject: string;
  scopes?: string[];
  input?: JsonValue;
  /** Setting this enables retries; the provider must honour it to stay safe. */
  idempotencyKey?: string;
  ttlSeconds?: number;
}

export interface InvocationSuccess {
  requestId: string;
  capability: { id: string; version: string };
  providerId: string;
  status: 'succeeded';
  output: JsonValue;
  durationMs: number;
}

export interface InvokeSuccess {
  ok: true;
  status: number;
  response: InvocationSuccess;
  attempts: number;
}

export interface InvokeFailure {
  ok: false;
  status: number;
  error: { code: string; message: string; details?: JsonValue };
  attempts: number;
  retryable: boolean;
}

export type InvokeResult = InvokeSuccess | InvokeFailure;

const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);

/**
 * Outbound client for a Commons node. It signs a fresh envelope per attempt,
 * applies a hard timeout, and only retries calls that carry an idempotency key.
 */
export class DshClient {
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: DshClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => new Date());
    this.sleep = options.sleepImpl ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  get nodeId(): string {
    return this.options.nodeId;
  }

  get endpoint(): string {
    return this.options.audience.endpoint.replace(/\/+$/, '');
  }

  async invoke(input: InvokeInput): Promise<InvokeResult> {
    const maxAttempts = Math.max(
      1,
      input.idempotencyKey === undefined ? 1 : (this.options.maxAttempts ?? 3),
    );
    let lastError: InvokeFailure | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const result = await this.attemptInvoke(input, attempt);
      if (result.ok || !result.retryable || attempt === maxAttempts) {
        return result;
      }
      lastError = result;
      await this.sleep(this.options.retryDelayMs ?? 100 * attempt);
    }

    return (
      lastError ?? {
        ok: false,
        status: 0,
        error: { code: 'INTERNAL_ERROR', message: 'no attempt was made' },
        attempts: maxAttempts,
        retryable: false,
      }
    );
  }

  async buildEnvelope(input: InvokeInput): Promise<InvocationEnvelope> {
    const ttl = input.ttlSeconds ?? this.options.envelopeTtlSeconds ?? 60;
    const issuedAt = this.now();
    const expiresAt = new Date(issuedAt.getTime() + ttl * 1000);
    const payload: EnvelopePayload = envelopePayloadSchema.parse({
      protocolVersion: PROTOCOL_VERSION,
      requestId: this.options.requestIdFactory ? this.options.requestIdFactory() : randomUuid(),
      issuer: this.options.nodeId,
      audience: this.options.audience.nodeId,
      capability: input.capability,
      subject: input.subject,
      scopes: input.scopes ?? [],
      issuedAt: issuedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
      nonce: this.options.nonceFactory ? this.options.nonceFactory() : randomUuid(),
      ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
      input: input.input ?? {},
    });
    return {
      payload,
      signature: await signCanonical(payload, this.options.privateKeyJwk, this.options.nodeId),
    };
  }

  async fetchCatalog(peer: {
    nodeId: string;
    endpoint: string;
    publicKeyJwk: Ed25519PublicJwk;
  }): Promise<CatalogVerification> {
    const url = `${peer.endpoint.replace(/\/+$/, '')}/v1/catalog/capabilities`;
    return readVerifiedCatalog(
      async (cursor) => {
        const response = await this.request(cursor ? `${url}?cursor=${cursor}` : url, {
          method: 'GET',
        });
        return boundedJson(response, 8 * 1024 * 1024);
      },
      { expectedNodeId: peer.nodeId, publicKeyJwk: peer.publicKeyJwk },
    );
  }

  async getDescriptor(): Promise<NodeDescriptor> {
    const url = `${this.endpoint}/.well-known/dsh-commons`;
    const response = await this.request(url, { method: 'GET' });
    const body = await boundedJson(response, 64 * 1024).catch(() => {
      throw new DshError('PEER_UNREACHABLE', 'Peer returned an unusable descriptor');
    });
    return nodeDescriptorSchema.parse(body);
  }

  private async attemptInvoke(input: InvokeInput, attempt: number): Promise<InvokeResult> {
    const envelope = await this.buildEnvelope(input);
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.endpoint}/v1/invocations`, {
        method: 'POST',
        redirect: 'error',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(envelope),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 10_000),
      });
    } catch (error) {
      return {
        ok: false,
        status: 0,
        error: {
          code: 'PEER_UNREACHABLE',
          message: error instanceof Error ? error.message : 'transport failure',
        },
        attempts: attempt,
        retryable: input.idempotencyKey !== undefined,
      };
    }

    const body = await safeJson(response);
    if (response.ok) {
      return {
        ok: true,
        status: response.status,
        response: body as InvocationSuccess,
        attempts: attempt,
      };
    }

    const error = extractError(body, response.status);
    return {
      ok: false,
      status: response.status,
      error,
      attempts: attempt,
      retryable: input.idempotencyKey !== undefined && RETRYABLE_STATUS.has(response.status),
    };
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 10_000),
      });
    } catch {
      throw new DshError('PEER_UNREACHABLE', `could not reach ${url}`);
    }
    if (!response.ok) {
      throw new DshError('PEER_UNREACHABLE', `${url} responded with ${response.status}`, {
        status: response.status,
      });
    }
    return response;
  }
}

function randomUuid(): string {
  return randomUUID();
}

async function safeJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    return {};
  }
}

function extractError(body: unknown, status: number): InvokeFailure['error'] {
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const error = (body as { error?: unknown }).error;
    if (typeof error === 'object' && error !== null && 'code' in error) {
      const record = error as Record<string, unknown>;
      return {
        code: typeof record['code'] === 'string' ? record['code'] : 'INTERNAL_ERROR',
        message: typeof record['message'] === 'string' ? record['message'] : 'request failed',
        ...(record['details'] === undefined ? {} : { details: record['details'] as JsonValue }),
      };
    }
  }
  return { code: status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST', message: `HTTP ${status}` };
}

async function boundedJson(response: Response, limit: number): Promise<unknown> {
  if (!response.body) throw new DshError('PEER_UNREACHABLE', 'Peer returned no response body');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw new Error('Peer response is too large');
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks, size).toString('utf8')) as unknown;
  } catch {
    throw new DshError('PEER_UNREACHABLE', 'Peer response is invalid or too large');
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
