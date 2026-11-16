import { describe, expect, it, vi } from 'vitest';
import {
  PROTOCOL_VERSION,
  keyPairFromSeed,
  signCanonical,
  verifyCanonical,
  type InvocationEnvelope,
} from '@dsh-commons/protocol';
import { DshClient, type InvokeInput } from './client.ts';

const caller = await keyPairFromSeed(new Uint8Array(32).fill(5));
const audience = await keyPairFromSeed(new Uint8Array(32).fill(6));

const baseInput: InvokeInput = {
  capability: { id: 'echo.echo', version: '1.0.0' },
  subject: 'user:alice',
  scopes: ['echo.read'],
  input: { hello: 'world' },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function client(overrides: Partial<ConstructorParameters<typeof DshClient>[0]> = {}): DshClient {
  let counter = 0;
  const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  return new DshClient({
    nodeId: caller.nodeId,
    privateKeyJwk: caller.privateKeyJwk,
    audience: { nodeId: audience.nodeId, endpoint: 'http://node-b.test' },
    now: () => new Date('2026-11-16T12:00:00.000Z'),
    requestIdFactory: () => uuid((counter += 1)),
    nonceFactory: () => `nonce-${String(counter).padStart(12, '0')}`,
    sleepImpl: async () => undefined,
    retryDelayMs: 0,
    ...overrides,
  });
}

const successBody = {
  requestId: 'x',
  capability: { id: 'echo.echo', version: '1.0.0' },
  providerId: 'echo',
  status: 'succeeded',
  output: { echo: { hello: 'world' } },
  durationMs: 3,
};

describe('DshClient.buildEnvelope', () => {
  it('produces a signed envelope with the expected routing fields', async () => {
    const clientUnderTest = client();
    const envelope = await clientUnderTest.buildEnvelope(baseInput);

    expect(envelope.payload.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(envelope.payload.issuer).toBe(caller.nodeId);
    expect(envelope.payload.audience).toBe(audience.nodeId);
    expect(envelope.payload.subject).toBe('user:alice');
    expect(envelope.payload.scopes).toEqual(['echo.read']);
    expect(envelope.payload.issuedAt).toBe('2026-11-16T12:00:00.000Z');
    expect(envelope.payload.expiresAt).toBe('2026-11-16T12:01:00.000Z');
    expect(envelope.payload.input).toEqual({ hello: 'world' });

    const verified = await verifyCanonical(
      envelope.payload,
      envelope.signature,
      caller.publicKeyJwk,
    );
    expect(verified.ok).toBe(true);
  });

  it('uses a distinct request id and nonce for every envelope', async () => {
    const clientUnderTest = client();
    const first = await clientUnderTest.buildEnvelope(baseInput);
    const second = await clientUnderTest.buildEnvelope(baseInput);
    expect(first.payload.requestId).not.toBe(second.payload.requestId);
    expect(first.payload.nonce).not.toBe(second.payload.nonce);
  });

  it('honours a custom TTL', async () => {
    const envelope = await client().buildEnvelope({ ...baseInput, ttlSeconds: 5 });
    const delta = Date.parse(envelope.payload.expiresAt) - Date.parse(envelope.payload.issuedAt);
    expect(delta).toBe(5_000);
  });
});

describe('DshClient.invoke', () => {
  it('signs the request and returns the provider response', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const envelope = JSON.parse(init?.body as string) as InvocationEnvelope;
      const verified = await verifyCanonical(
        envelope.payload,
        envelope.signature,
        caller.publicKeyJwk,
      );
      expect(verified.ok).toBe(true);
      return jsonResponse(successBody);
    });

    const result = await client({ fetchImpl: fetchImpl as typeof fetch }).invoke(baseInput);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.status).toBe(200);
      expect(result.response.output).toEqual({ echo: { hello: 'world' } });
      expect(result.attempts).toBe(1);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('returns the protocol error code without retrying a 4xx', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: { code: 'NO_GRANT', message: 'no grant' } }, 403),
    );
    const result = await client({ fetchImpl: fetchImpl as typeof fetch }).invoke({
      ...baseInput,
      idempotencyKey: 'idem-123456',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
      expect(result.error.code).toBe('NO_GRANT');
      expect(result.retryable).toBe(false);
      expect(result.attempts).toBe(1);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('retries retryable failures only when an idempotency key is present', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'PROVIDER_TIMEOUT', message: 'x' } }, 504),
      )
      .mockResolvedValueOnce(jsonResponse(successBody));

    const result = await client({ fetchImpl: fetchImpl as typeof fetch }).invoke({
      ...baseInput,
      idempotencyKey: 'idem-123456',
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.attempts).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('does not retry without an idempotency key', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: { code: 'PROVIDER_TIMEOUT', message: 'x' } }, 504),
    );
    const result = await client({ fetchImpl: fetchImpl as typeof fetch }).invoke(baseInput);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.attempts).toBe(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('retries transport failures for idempotent calls and reports them', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const result = await client({
      fetchImpl: fetchImpl as typeof fetch,
      maxAttempts: 3,
    }).invoke({ ...baseInput, idempotencyKey: 'idem-123456' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('PEER_UNREACHABLE');
      expect(result.attempts).toBe(3);
      expect(result.retryable).toBe(true);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('gives up after the configured number of attempts', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: { code: 'PROVIDER_ERROR', message: 'x' } }, 503),
    );
    const result = await client({
      fetchImpl: fetchImpl as typeof fetch,
      maxAttempts: 2,
    }).invoke({ ...baseInput, idempotencyKey: 'idem-123456' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.attempts).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('DshClient catalog helpers', () => {
  const manifest = {
    schemaVersion: 'dsh.manifest/1',
    id: 'echo.echo',
    version: '1.0.0',
    title: 'Echo',
    description: 'echo',
    provider: { id: 'echo', kind: 'local' },
    requiredScopes: ['echo.read'],
    input: { mediaType: 'application/json' },
    output: { mediaType: 'application/json' },
    tags: [],
    publishedAt: '2026-11-16T00:00:00.000Z',
  };

  it('fetches and verifies a peer catalog', async () => {
    const signature = await signCanonical(manifest, audience.privateKeyJwk, audience.nodeId);
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        protocolVersion: PROTOCOL_VERSION,
        nodeId: audience.nodeId,
        generatedAt: '2026-11-16T00:00:00.000Z',
        entries: [{ manifest, signer: audience.nodeId, signature }],
      }),
    );

    const verification = await client({ fetchImpl: fetchImpl as typeof fetch }).fetchCatalog({
      nodeId: audience.nodeId,
      endpoint: 'http://node-b.test',
      publicKeyJwk: audience.publicKeyJwk,
    });
    expect(verification.entries).toHaveLength(1);
    expect(verification.dropped).toHaveLength(0);
  });

  it('drops catalog entries that are not signed by the peer', async () => {
    const signature = await signCanonical(
      { ...manifest, title: 'Injected' },
      audience.privateKeyJwk,
      audience.nodeId,
    );
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        protocolVersion: PROTOCOL_VERSION,
        nodeId: audience.nodeId,
        generatedAt: '2026-11-16T00:00:00.000Z',
        entries: [{ manifest, signer: audience.nodeId, signature }],
      }),
    );

    const verification = await client({ fetchImpl: fetchImpl as typeof fetch }).fetchCatalog({
      nodeId: audience.nodeId,
      endpoint: 'http://node-b.test',
      publicKeyJwk: audience.publicKeyJwk,
    });
    expect(verification.entries).toHaveLength(0);
    expect(verification.dropped[0]?.reason).toBe('signature_invalid');
  });

  it('loads and validates the peer descriptor', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        protocolVersion: PROTOCOL_VERSION,
        nodeId: audience.nodeId,
        name: 'node-b',
        publicKey: audience.publicKeyJwk,
        supportedProtocolVersions: [PROTOCOL_VERSION],
        endpoints: {
          invocations: 'http://node-b.test/v1/invocations',
          catalog: 'http://node-b.test/v1/catalog/capabilities',
          wellKnown: 'http://node-b.test/.well-known/dsh-commons',
        },
        generatedAt: '2026-11-16T00:00:00.000Z',
      }),
    );
    const descriptor = await client({ fetchImpl: fetchImpl as typeof fetch }).getDescriptor();
    expect(descriptor.nodeId).toBe(audience.nodeId);
  });

  it('surfaces unreachable peers as PEER_UNREACHABLE', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(
      client({ fetchImpl: fetchImpl as typeof fetch }).getDescriptor(),
    ).rejects.toMatchObject({ code: 'PEER_UNREACHABLE' });
  });
});
