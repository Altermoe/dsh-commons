import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  keyPairFromSeed,
  PROTOCOL_VERSION,
  signCanonical,
  type CapabilityManifest,
  type NodeDescriptor,
  type NodeKeyPair,
} from '@dsh-commons/protocol';
import { describe, expect, it } from 'vitest';
import { CommonsPluginError, isCommonsPluginError } from './errors.js';
import {
  CommonsGateway,
  createAdminGateway,
  createRootAdminGateway,
  getNodeDescriptor,
  type GatewayOptions,
} from './gateway.js';

const identity = await keyPairFromSeed(new Uint8Array(32).fill(9));
const peerKey = await keyPairFromSeed(new Uint8Array(32).fill(10));
const otherKey = await keyPairFromSeed(new Uint8Array(32).fill(11));

const manifestFor = (overrides: Partial<CapabilityManifest> = {}): CapabilityManifest => ({
  schemaVersion: 'dsh.manifest/1',
  id: 'echo.echo',
  version: '1.0.0',
  title: 'Echo capability',
  description: 'Echoes the supplied input back to the caller.',
  provider: { id: 'echo', kind: 'local' },
  requiredScopes: ['echo.read'],
  input: { mediaType: 'application/json' },
  output: { mediaType: 'application/json' },
  tags: ['test'],
  publishedAt: '2026-11-16T00:00:00.000Z',
  ...overrides,
});

const descriptorFor = (node: NodeKeyPair, name: string): NodeDescriptor => ({
  protocolVersion: PROTOCOL_VERSION,
  nodeId: node.nodeId,
  name,
  publicKey: node.publicKeyJwk,
  supportedProtocolVersions: [PROTOCOL_VERSION],
  endpoints: {
    invocations: '/v1/invocations',
    catalog: '/v1/catalog/capabilities',
    wellKnown: '/.well-known/dsh-commons',
  },
  generatedAt: '2026-11-16T00:00:00.000Z',
});

async function signedEntry(
  node: NodeKeyPair,
  manifest: CapabilityManifest,
  overrides: { signer?: string; manifestOverride?: CapabilityManifest } = {},
): Promise<Record<string, unknown>> {
  const signedManifest = overrides.manifestOverride ?? manifest;
  return {
    manifest: signedManifest,
    signer: overrides.signer ?? node.nodeId,
    signature: await signCanonical(signedManifest, node.privateKeyJwk, node.nodeId),
  };
}

async function catalogBody(
  node: NodeKeyPair,
  entries: Record<string, unknown>[],
): Promise<Record<string, unknown>> {
  return {
    protocolVersion: PROTOCOL_VERSION,
    nodeId: node.nodeId,
    generatedAt: '2026-11-16T00:00:00.000Z',
    entries,
  };
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const errorJson = (code: string, status: number, details?: unknown): Response =>
  json(
    { error: { code, message: `failure ${code}`, ...(details === undefined ? {} : { details }) } },
    status,
  );

interface FetchCall {
  readonly url: string;
  readonly init: RequestInit;
}

type RouteHandler = (url: string, init: RequestInit) => Response | Promise<Response>;

interface Harness {
  readonly gateway: CommonsGateway;
  readonly calls: FetchCall[];
}

function newGateway(handler: RouteHandler, overrides: Partial<GatewayOptions> = {}): Harness {
  const calls: FetchCall[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const requestInit = init ?? {};
    calls.push({ url, init: requestInit });
    return handler(url, requestInit);
  }) as typeof fetch;
  const gateway = new CommonsGateway({
    identity,
    node: { alias: 'local', endpoint: 'http://local.test' },
    peers: [
      {
        alias: 'peer',
        endpoint: 'http://peer.test',
        nodeId: peerKey.nodeId,
        publicKeyJwk: peerKey.publicKeyJwk,
      },
    ],
    timeoutMs: 1000,
    now: () => new Date('2026-11-16T00:00:00.000Z'),
    fetchImpl,
    ...overrides,
  });
  return { gateway, calls };
}

function pathOf(url: string): string {
  return new URL(url).pathname;
}

/** The fake fetch only ever receives a JSON string body. */
function requestBodyOf(init: RequestInit | undefined): string {
  return typeof init?.body === 'string' ? init.body : '{}';
}

function adminGateway(options: { token?: string; node?: GatewayOptions['node'] } = {}): Harness {
  return newGateway(() => errorJson('INTERNAL_ERROR', 500), {
    admin: { token: options.token ?? 'test-admin-token' },
    node: options.node,
  });
}

describe('CommonsGateway nodes and identity', () => {
  it('lists the optional local node first and configured peers after it', () => {
    const { gateway } = newGateway(() => errorJson('INTERNAL_ERROR', 500));
    const nodes = gateway.nodes();
    expect(nodes.map((node) => [node.alias, node.kind, node.nodeId])).toEqual([
      ['local', 'local', identity.nodeId],
      ['peer', 'peer', peerKey.nodeId],
    ]);
    expect(nodes[1]?.publicKeyJwk).toEqual(peerKey.publicKeyJwk);
    expect(gateway.node('peer')?.alias).toBe('peer');
    expect(gateway.node('missing')).toBeUndefined();
    expect(gateway.identity).toEqual(identity);
  });

  it('returns copies of the node list', () => {
    const { gateway } = newGateway(() => errorJson('INTERNAL_ERROR', 500));
    const nodes = gateway.nodes() as unknown as { alias: string }[];
    nodes.pop();
    expect(gateway.nodes()).toHaveLength(2);
  });

  it('works without a local node', () => {
    const { gateway } = newAgentWithoutNode();
    expect(gateway.nodes().map((node) => node.kind)).toEqual(['peer']);
    expect(gateway.admin).toBeUndefined();
  });

  it('defaults the envelope subject to the identity node and honours an explicit subject', () => {
    const defaults = newGateway(() => errorJson('INTERNAL_ERROR', 500));
    expect(defaults.gateway.subject).toBe(`node:${identity.nodeId}`);
    const explicit = newGateway(() => errorJson('INTERNAL_ERROR', 500), { subject: 'user:alice' });
    expect(explicit.gateway.subject).toBe('user:alice');
  });

  it('exposes admin exactly when a local node and token are configured', () => {
    expect(newGateway(() => errorJson('INTERNAL_ERROR', 500)).gateway.admin).toBeUndefined();
    expect(
      newGateway(() => errorJson('INTERNAL_ERROR', 500), { admin: { token: 'token' } }).gateway
        .admin,
    ).toBeDefined();
    expect(adminGateway({ node: undefined }).gateway.admin).toBeUndefined();
  });

  it('rejects duplicate node aliases', () => {
    let thrown: unknown;
    try {
      newGateway(() => errorJson('INTERNAL_ERROR', 500), {
        peers: [
          {
            alias: 'local',
            endpoint: 'http://peer.test',
            nodeId: peerKey.nodeId,
            publicKeyJwk: peerKey.publicKeyJwk,
          },
        ],
      });
    } catch (error) {
      thrown = error;
    }
    expect(isCommonsPluginError(thrown)).toBe(true);
    expect((thrown as CommonsPluginError).code).toBe('COMMONS_PLUGIN_CONFIG_INVALID');
  });
});

function newAgentWithoutNode(): Harness {
  return newGateway(() => errorJson('INTERNAL_ERROR', 500), {
    node: undefined,
    peers: [
      {
        alias: 'peer',
        endpoint: 'http://peer.test',
        nodeId: peerKey.nodeId,
        publicKeyJwk: peerKey.publicKeyJwk,
      },
    ],
  });
}

describe('CommonsGateway descriptors and health', () => {
  it('fetches and validates a descriptor', async () => {
    const { gateway, calls } = newGateway((url) =>
      pathOf(url) === '/.well-known/dsh-commons'
        ? json(
            url.includes('peer.test')
              ? descriptorFor(peerKey, 'node-b')
              : descriptorFor(identity, 'node-a'),
          )
        : errorJson('INTERNAL_ERROR', 500),
    );
    const peer = await gateway.descriptor('peer');
    expect(peer).toEqual(descriptorFor(peerKey, 'node-b'));
    expect(calls[0]?.url).toBe('http://peer.test/.well-known/dsh-commons');

    const local = await gateway.descriptor('local');
    expect(local.nodeId).toBe(identity.nodeId);
    expect(local.name).toBe('node-a');
  });

  it('rejects a descriptor whose identity does not match the configured node', async () => {
    const { gateway } = newGateway(() => json(descriptorFor(peerKey, 'node-b')));
    await expect(gateway.descriptor('local')).rejects.toMatchObject({
      code: 'CATALOG_SIGNATURE_INVALID',
    });
  });

  it('maps transport and malformed-descriptor failures to protocol codes', async () => {
    const transport = newGateway(() => {
      throw new Error('connection refused');
    });
    await expect(transport.gateway.descriptor('peer')).rejects.toMatchObject({
      code: 'PEER_UNREACHABLE',
    });

    const malformed = newGateway(() => json({ unexpected: true }));
    await expect(malformed.gateway.descriptor('peer')).rejects.toMatchObject({
      code: 'PEER_UNREACHABLE',
      message: expect.stringContaining('invalid descriptor') as unknown as string,
    });
  });

  it('reports health per node without rejecting on offline nodes', async () => {
    const { gateway } = newGateway((url) => {
      if (pathOf(url) === '/.well-known/dsh-commons' && url.includes('local.test')) {
        return json(descriptorFor(identity, 'node-a'));
      }
      throw new Error('unreachable');
    });
    const statuses = await gateway.status();
    expect(statuses).toHaveLength(2);
    expect(statuses[0]).toMatchObject({
      alias: 'local',
      kind: 'local',
      nodeId: identity.nodeId,
      name: 'node-a',
      online: true,
    });
    expect(statuses[0]?.error).toBeUndefined();
    expect(statuses[1]).toMatchObject({
      alias: 'peer',
      kind: 'peer',
      nodeId: peerKey.nodeId,
      online: false,
    });
    expect(statuses[1]?.error).toContain('PEER_UNREACHABLE');
  });

  it('describes non-protocol failures defensively', () => {
    const { gateway } = newGateway(() => errorJson('INTERNAL_ERROR', 500));
    const privateGateway = gateway as unknown as { describeFailure(value: unknown): string };
    expect(privateGateway.describeFailure.call(gateway, 'boom')).toBe(
      'INTERNAL_ERROR: unexpected plugin failure',
    );
    expect(privateGateway.describeFailure.call(gateway, new Error('boom'))).toBe(
      'INTERNAL_ERROR: boom',
    );
  });
});

describe('CommonsGateway catalog', () => {
  it('returns verified entries and dropped records', async () => {
    const manifest = manifestFor();
    const validEntry = await signedEntry(peerKey, manifest);
    const tamperedEntry = { ...validEntry, manifest: manifestFor({ title: 'Tampered' }) };
    const { gateway } = newGateway(async () =>
      json(await catalogBody(peerKey, [validEntry, tamperedEntry])),
    );

    const snapshot = await gateway.catalog('peer');
    expect(snapshot.node).toEqual({
      alias: 'peer',
      kind: 'peer',
      endpoint: 'http://peer.test',
      nodeId: peerKey.nodeId,
    });
    expect(snapshot.entries).toHaveLength(1);
    expect(snapshot.entries[0]?.manifest.id).toBe('echo.echo');
    expect(snapshot.dropped).toEqual([
      { id: 'echo.echo', version: '1.0.0', signer: peerKey.nodeId, reason: 'signature_invalid' },
    ]);
  });

  it('drops entries signed for another node', async () => {
    const foreignEntry = await signedEntry(otherKey, manifestFor());
    const { gateway } = newGateway(async () => json(await catalogBody(peerKey, [foreignEntry])));
    const snapshot = await gateway.catalog('peer');
    expect(snapshot.entries).toEqual([]);
    expect(snapshot.dropped[0]?.reason).toBe('signer_mismatch');
  });

  it('verifies the local catalog against the configured identity', async () => {
    const entry = await signedEntry(identity, manifestFor());
    const { gateway } = newGateway(async (url) =>
      url.includes('local.test')
        ? json(await catalogBody(identity, [entry]))
        : errorJson('INTERNAL_ERROR', 500),
    );
    const snapshot = await gateway.catalog('local');
    expect(snapshot.node.kind).toBe('local');
    expect(snapshot.entries).toHaveLength(1);
  });

  it('maps catalog transport and malformed-body failures', async () => {
    const transport = newGateway(() => {
      throw new Error('connection refused');
    });
    await expect(transport.gateway.catalog('peer')).rejects.toMatchObject({
      code: 'PEER_UNREACHABLE',
    });

    const malformed = newGateway(() => json({ entries: 'nope' }));
    await expect(malformed.gateway.catalog('peer')).rejects.toMatchObject({
      code: 'CATALOG_SIGNATURE_INVALID',
    });
  });

  it('rejects unknown aliases', async () => {
    const { gateway } = newGateway(() => errorJson('INTERNAL_ERROR', 500));
    await expect(gateway.catalog('missing')).rejects.toMatchObject({
      code: 'COMMONS_PLUGIN_UNKNOWN_NODE',
    });
  });

  it('rejects a peer without a pinned public key', async () => {
    const { gateway } = newGateway(() => errorJson('INTERNAL_ERROR', 500), {
      peers: [
        {
          alias: 'peer',
          endpoint: 'http://peer.test',
          nodeId: peerKey.nodeId,
          publicKeyJwk: undefined as never,
        },
      ],
    });
    await expect(gateway.catalog('peer')).rejects.toMatchObject({
      code: 'COMMONS_PLUGIN_CONFIG_INVALID',
    });
  });
});

describe('CommonsGateway manifest', () => {
  it('fetches a capability manifest from a public catalog route', async () => {
    const manifest = manifestFor({ title: 'Remote echo' });
    const { gateway, calls } = newGateway((url) =>
      pathOf(url) === '/v1/catalog/capabilities/echo.echo/1.0.0'
        ? json({ manifest, status: 'published' })
        : errorJson('INTERNAL_ERROR', 500),
    );
    const fetched = await gateway.manifest('peer', 'echo.echo', '1.0.0');
    expect(fetched).toEqual(manifest);
    expect(calls[0]?.url).toBe('http://peer.test/v1/catalog/capabilities/echo.echo/1.0.0');
    expect(calls[0]?.init.method).toBe('GET');
  });

  it('keeps protocol error codes from the node unchanged', async () => {
    const { gateway } = newGateway(() => errorJson('CAPABILITY_NOT_FOUND', 404));
    const pending = gateway.manifest('peer', 'missing.cap', '1.0.0');
    await expect(pending).rejects.toMatchObject({
      code: 'CAPABILITY_NOT_FOUND',
      httpStatus: 404,
    });
  });

  it('maps unknown error codes to the HTTP-derived protocol code', async () => {
    const badRequest = newGateway(() =>
      json({ error: { code: 'SOMETHING_NEW', message: 'new' } }, 400),
    );
    await expect(badRequest.gateway.manifest('peer', 'echo.echo', '1.0.0')).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    const serverError = newGateway(() =>
      json({ error: { code: 'SOMETHING_NEW', message: 'new' } }, 500),
    );
    await expect(serverError.gateway.manifest('peer', 'echo.echo', '1.0.0')).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
    });
  });

  it('rejects malformed manifests and transport failures', async () => {
    const malformed = newGateway(() => json({ manifest: { id: 'x' }, status: 'published' }));
    await expect(malformed.gateway.manifest('peer', 'echo.echo', '1.0.0')).rejects.toMatchObject({
      code: 'PEER_UNREACHABLE',
    });

    const transport = newGateway(() => {
      throw new Error('offline');
    });
    await expect(transport.gateway.manifest('peer', 'echo.echo', '1.0.0')).rejects.toMatchObject({
      code: 'PEER_UNREACHABLE',
    });
  });
});

describe('CommonsGateway invoke', () => {
  const successBody = {
    requestId: 'req-1',
    capability: { id: 'echo.echo', version: '1.0.0' },
    providerId: 'echo',
    status: 'succeeded',
    output: { echo: { hello: 'world' } },
    durationMs: 7,
  };

  function invokeHarness(
    options: { subject?: string; invocation?: Response; manifestStatus?: number } = {},
  ): Harness {
    return newGateway(
      async (url, init) => {
        if (pathOf(url) === '/v1/catalog/capabilities/echo.echo/1.0.0') {
          if (options.manifestStatus !== undefined) {
            return errorJson('CAPABILITY_NOT_FOUND', options.manifestStatus);
          }
          return json({ manifest: manifestFor(), status: 'published' });
        }
        if (pathOf(url) === '/v1/invocations' && init.method === 'POST') {
          if (options.invocation !== undefined) return options.invocation;
          return json(successBody);
        }
        return errorJson('INTERNAL_ERROR', 500);
      },
      options.subject === undefined ? {} : { subject: options.subject },
    );
  }

  it('signs an envelope with the configured subject and required scopes', async () => {
    const harness = invokeHarness();
    const result = await harness.gateway.invoke({
      node: 'peer',
      capability: { id: 'echo.echo', version: '1.0.0' },
      input: { hello: 'world' },
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.response.output).toEqual({ echo: { hello: 'world' } });

    const invocation = harness.calls.find((call) => pathOf(call.url) === '/v1/invocations');
    expect(invocation).toBeDefined();
    const envelope = JSON.parse(requestBodyOf(invocation?.init)) as {
      payload: Record<string, unknown>;
      signature: string;
    };
    expect(envelope.payload).toMatchObject({
      issuer: identity.nodeId,
      audience: peerKey.nodeId,
      subject: `node:${identity.nodeId}`,
      capability: { id: 'echo.echo', version: '1.0.0' },
      scopes: ['echo.read'],
      input: { hello: 'world' },
      issuedAt: '2026-11-16T00:00:00.000Z',
    });
    expect(envelope.payload['idempotencyKey']).toBeUndefined();
    expect(envelope.signature.length).toBeGreaterThan(16);
  });

  it('honours an explicit subject and a caller-supplied idempotency key', async () => {
    const harness = invokeHarness({ subject: 'user:alice@example.com' });
    const result = await harness.gateway.invoke({
      node: 'peer',
      capability: { id: 'echo.echo', version: '1.0.0' },
      input: {},
      idempotencyKey: 'idem-0001',
    });
    expect(result.ok).toBe(true);
    const invocation = harness.calls.find((call) => pathOf(call.url) === '/v1/invocations');
    const envelope = JSON.parse(requestBodyOf(invocation?.init)) as {
      payload: Record<string, unknown>;
    };
    expect(envelope.payload['subject']).toBe('user:alice@example.com');
    expect(envelope.payload['idempotencyKey']).toBe('idem-0001');
  });

  it('refuses to invoke the local node and unknown aliases', async () => {
    const harness = invokeHarness();
    const local = harness.gateway.invoke({
      node: 'local',
      capability: { id: 'echo.echo', version: '1.0.0' },
      input: {},
    });
    await expect(local).rejects.toMatchObject({ code: 'COMMONS_PLUGIN_LOCAL_NOT_INVOCABLE' });
    const unknown = harness.gateway.invoke({
      node: 'missing',
      capability: { id: 'echo.echo', version: '1.0.0' },
      input: {},
    });
    await expect(unknown).rejects.toMatchObject({ code: 'COMMONS_PLUGIN_UNKNOWN_NODE' });
    expect(harness.calls).toEqual([]);
  });

  it('rejects before invoking when the manifest cannot be resolved', async () => {
    const harness = invokeHarness({ manifestStatus: 404 });
    await expect(
      harness.gateway.invoke({
        node: 'peer',
        capability: { id: 'echo.echo', version: '1.0.0' },
        input: {},
      }),
    ).rejects.toMatchObject({ code: 'CAPABILITY_NOT_FOUND' });
    expect(harness.calls.some((call) => pathOf(call.url) === '/v1/invocations')).toBe(false);
  });

  it('returns a failure result for protocol rejections', async () => {
    const harness = invokeHarness({
      invocation: errorJson('NO_GRANT', 403, { missingScopes: ['echo.read'] }),
    });
    const result = await harness.gateway.invoke({
      node: 'peer',
      capability: { id: 'echo.echo', version: '1.0.0' },
      input: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
      expect(result.error.code).toBe('NO_GRANT');
      expect(result.error.details).toEqual({ missingScopes: ['echo.read'] });
    }
  });

  it('returns a transport failure result when the peer disappears mid-call', async () => {
    const harness = newGateway((url) => {
      if (pathOf(url) === '/v1/catalog/capabilities/echo.echo/1.0.0') {
        return json({ manifest: manifestFor(), status: 'published' });
      }
      throw new Error('offline');
    });
    const result = await harness.gateway.invoke({
      node: 'peer',
      capability: { id: 'echo.echo', version: '1.0.0' },
      input: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(0);
      expect(result.error.code).toBe('PEER_UNREACHABLE');
      expect(result.attempts).toBe(1);
    }
  });
});

describe('CommonsGateway admin', () => {
  interface AdminRoute {
    method: string;
    path: string;
    body: unknown;
  }

  function adminHarness(routes: (request: AdminRoute) => Response): {
    harness: Harness;
    requests: AdminRoute[];
    headers: (string | null)[];
  } {
    const requests: AdminRoute[] = [];
    const headers: (string | null)[] = [];
    const harness = newGateway(
      (url, init) => {
        const request: AdminRoute = {
          method: init.method ?? 'GET',
          path: pathOf(url),
          body: init.body === undefined ? undefined : JSON.parse(requestBodyOf(init)),
        };
        requests.push(request);
        headers.push(new Headers(init.headers).get('x-dsh-admin-token'));
        return routes(request);
      },
      { admin: { token: 'test-admin-token' } },
    );
    return { harness, requests, headers };
  }

  it('talks to the local node admin API with the admin token header', async () => {
    const { harness, requests, headers } = adminHarness((request) => {
      switch (`${request.method} ${request.path}`) {
        case 'GET /v1/grants':
          return json({ grants: [{ grantId: 'grant-1' }] });
        case 'POST /v1/grants':
          return json({ grant: { grantId: 'grant-2', ...(request.body as object) } });
        case 'DELETE /v1/grants/grant-2':
          return json({ grant: { grantId: 'grant-2', revokedAt: '2026-11-16T00:00:00.000Z' } });
        case 'GET /v1/peers':
          return json({ peers: [{ nodeId: peerKey.nodeId }] });
        case 'POST /v1/peers':
          return json({ peer: { nodeId: peerKey.nodeId, ...(request.body as object) } });
        case 'GET /v1/audit/invocations':
          return json({ invocations: [{ requestId: 'req-1' }] });
        case 'POST /v1/catalog/capabilities':
          return json({ capability: { id: 'echo.echo', version: '1.0.0', status: 'published' } });
        case 'DELETE /v1/catalog/capabilities/echo.echo/1.0.0':
          return json({ capability: { id: 'echo.echo', version: '1.0.0', status: 'retired' } });
        case 'POST /v1/im/channels/chan-1/publish':
          return json({ posted: { id: 'message-1' }, entries: [] });
        default:
          if (request.method === 'DELETE' && request.path.startsWith('/v1/peers/')) {
            return json({
              peer: { nodeId: peerKey.nodeId, revokedAt: '2026-11-16T00:00:00.000Z' },
            });
          }
          return errorJson('NOT_FOUND', 404);
      }
    });

    const admin = harness.gateway.admin;
    expect(admin).toBeDefined();
    if (admin === undefined) return;

    await expect(admin.listGrants()).resolves.toEqual([{ grantId: 'grant-1' }]);
    await expect(
      admin.createGrant({
        subject: 'user:alice',
        capabilityId: 'echo.echo',
        scopes: ['echo.read'],
        expiresAt: '2026-12-01T00:00:00.000Z',
      }),
    ).resolves.toMatchObject({ grantId: 'grant-2', subject: 'user:alice' });
    await expect(admin.revokeGrant('grant-2')).resolves.toMatchObject({ grantId: 'grant-2' });
    await expect(admin.listPeers()).resolves.toEqual([{ nodeId: peerKey.nodeId }]);
    await expect(
      admin.upsertPeer({
        nodeId: peerKey.nodeId,
        name: 'node-b',
        endpoint: 'http://peer.test',
        publicKeyJwk: peerKey.publicKeyJwk,
        trustLevel: 'invoke',
      }),
    ).resolves.toMatchObject({ nodeId: peerKey.nodeId, trustLevel: 'invoke' });
    await expect(admin.revokePeer(peerKey.nodeId)).resolves.toMatchObject({
      nodeId: peerKey.nodeId,
    });
    await expect(admin.listAudit()).resolves.toEqual([{ requestId: 'req-1' }]);
    await expect(admin.publish(manifestFor())).resolves.toMatchObject({ id: 'echo.echo' });
    await expect(admin.retire('echo.echo', '1.0.0')).resolves.toMatchObject({ status: 'retired' });
    await expect(admin.publishIm('chan-1', peerKey.nodeId)).resolves.toMatchObject({
      posted: { id: 'message-1' },
    });

    expect(headers.every((header) => header === 'test-admin-token')).toBe(true);
    expect(
      requests.find((request) => request.method === 'GET' && request.path === '/v1/grants')?.path,
    ).toBe('/v1/grants');
    expect(
      requests.find((request) => request.method === 'POST' && request.path === '/v1/peers')?.body,
    ).toMatchObject({ nodeId: peerKey.nodeId, trustLevel: 'invoke' });
  });

  it('passes query parameters for lists', async () => {
    const urls: string[] = [];
    const harness = newGateway(
      (url) => {
        urls.push(url);
        return pathOf(url) === '/v1/grants'
          ? json({ grants: [] })
          : json({ peers: [], invocations: [] });
      },
      { admin: { token: 'test-admin-token' } },
    );
    const admin = harness.gateway.admin;
    if (admin === undefined) throw new Error('admin expected');
    await admin.listGrants(2000);
    await admin.listPeers(true);
    await admin.listAudit(0);
    expect(urls[0]).toBe('http://local.test/v1/grants?limit=200');
    expect(urls[1]).toBe('http://local.test/v1/peers?includeRevoked=true');
    expect(urls[2]).toBe('http://local.test/v1/audit/invocations?limit=1');
  });

  it('normalizes admin protocol errors and transport failures', async () => {
    const unauthorized = newGateway(() => errorJson('UNAUTHENTICATED', 401), {
      admin: { token: 'wrong-token' },
    });
    await expect(unauthorized.gateway.admin?.listGrants()).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
      httpStatus: 401,
    });

    const transport = newGateway(
      () => {
        throw new Error('offline');
      },
      { admin: { token: 'test-admin-token' } },
    );
    await expect(transport.gateway.admin?.listGrants()).rejects.toMatchObject({
      code: 'PEER_UNREACHABLE',
    });

    const invalidJson = newGateway(
      () =>
        new Response('not-json', { status: 200, headers: { 'content-type': 'application/json' } }),
      { admin: { token: 'test-admin-token' } },
    );
    await expect(invalidJson.gateway.admin?.listGrants()).rejects.toMatchObject({
      code: 'PEER_UNREACHABLE',
    });

    const missingField = newGateway(() => json({ grants: 'nope' }), {
      admin: { token: 'test-admin-token' },
    });
    await expect(missingField.gateway.admin?.listGrants()).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
    });
  });

  it('never exposes admin operations without a token', async () => {
    const { gateway } = newGateway(() => errorJson('INTERNAL_ERROR', 500));
    expect(gateway.admin).toBeUndefined();
    const admin = createAdminGateway({
      name: 'remote',
      endpoint: 'http://remote.test',
      token: '',
      auth: 'token',
    });
    await expect(admin.listGrants()).rejects.toMatchObject({
      code: 'COMMONS_PLUGIN_ADMIN_DISABLED',
    });
  });
});

describe('createAdminGateway', () => {
  it('accepts only settings for the expected node and keeps upstream credentials out of errors', async () => {
    const token = 'test-admin-settings-token';
    const settings = {
      nodeName: 'Node settings',
      logMaxSizeMb: 64,
      logRetentionDays: 30,
      uploadMaxSizeMb: 16,
      chatRetentionDays: 60,
    };
    const payload = { nodeId: peerKey.nodeId, revision: 0, settings };
    const server = createServer((req, res) => {
      if (req.url === '/legacy/v1/admin/settings') {
        res.writeHead(404).end('not found');
        return;
      }
      if (req.url === '/rejected/v1/admin/settings') {
        const echoedToken = req.headers['x-dsh-admin-token'];
        res.writeHead(401).end(
          JSON.stringify({
            error: {
              code: 'UNAUTHENTICATED',
              message: echoedToken,
              details: { token: echoedToken },
            },
          }),
        );
        return;
      }
      res.writeHead(200).end(JSON.stringify(payload));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const admin = (prefix = '') =>
      createAdminGateway({ endpoint: endpoint + prefix, name: 'node', auth: 'token', token });
    try {
      await expect(admin().readNodeSettings(peerKey.nodeId)).resolves.toEqual(payload);
      await expect(admin().readNodeSettings(otherKey.nodeId)).rejects.toMatchObject({
        code: 'AUDIENCE_MISMATCH',
      });
      await expect(admin('/legacy').readNodeSettings(peerKey.nodeId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(admin('/rejected').readNodeSettings(peerKey.nodeId)).rejects.toMatchObject({
        code: 'UNAUTHENTICATED',
        message: expect.not.stringContaining(token),
        details: undefined,
      });
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it('sends each credential only to its own target and rejects redirects', async () => {
    const received: { url?: string; token?: string | string[]; bearer?: string }[] = [];
    const server = createServer((req, res) => {
      received.push({
        url: req.url,
        token: req.headers['x-dsh-admin-token'],
        bearer: req.headers.authorization,
      });
      if (req.url?.startsWith('/east/v1/peers')) {
        res.writeHead(307, { location: '/west/v1/peers' }).end();
      } else {
        res
          .writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify({ grants: [] }));
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const east = createAdminGateway({
        name: 'east',
        endpoint: `${base}/east/`,
        auth: 'token',
        token: 'east-only',
      });
      const west = createAdminGateway({
        name: 'west',
        endpoint: `${base}/west`,
        auth: 'iam',
        token: 'west-only',
      });
      await east.listGrants();
      await west.listGrants();
      await expect(east.listPeers()).rejects.toMatchObject({ code: 'PEER_UNREACHABLE' });
      expect(received).toEqual([
        { url: '/east/v1/grants?limit=50', token: 'east-only', bearer: undefined },
        { url: '/west/v1/grants?limit=50', token: undefined, bearer: 'Bearer west-only' },
        { url: '/east/v1/peers?includeRevoked=false', token: 'east-only', bearer: undefined },
      ]);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});

describe('root administrator transport', () => {
  const claim = {
    nodeId: peerKey.nodeId,
    setupCode: `dsh-setup-${'a'.repeat(43)}`,
    credential: `dsh-root-${'b'.repeat(43)}`,
  };
  const available = { nodeId: peerKey.nodeId, state: 'available', administrator: false };
  const claimed = { nodeId: peerKey.nodeId, state: 'claimed', administrator: true };

  it('reads the descriptor and claims root access on the selected endpoint without following redirects', async () => {
    const received: { url?: string; method?: string; token?: string | string[]; body: string }[] =
      [];
    const server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += String(chunk);
      received.push({
        url: req.url,
        method: req.method,
        token: req.headers['x-dsh-admin-token'],
        body,
      });
      if (req.url === '/other/v1/admin/root') {
        res.writeHead(307, { location: '/real/v1/admin/root' }).end();
        return;
      }
      const value =
        req.url === '/real/.well-known/dsh-commons'
          ? descriptorFor(peerKey, 'Node')
          : req.method === 'POST' || req.headers['x-dsh-admin-token'] === claim.credential
            ? claimed
            : available;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const endpoint = `${base}/real/`;
      const gateway = createRootAdminGateway({ endpoint });
      await expect(getNodeDescriptor(endpoint)).resolves.toEqual(descriptorFor(peerKey, 'Node'));
      await expect(gateway.status()).resolves.toEqual(available);
      await expect(gateway.claim(claim)).resolves.toEqual(claimed);
      await expect(gateway.status(claim.credential)).resolves.toEqual(claimed);
      await expect(
        createRootAdminGateway({ endpoint: `${base}/other` }).claim(claim),
      ).rejects.toMatchObject({ code: 'PEER_UNREACHABLE' });
      expect(received).toEqual([
        { url: '/real/.well-known/dsh-commons', method: 'GET', token: undefined, body: '' },
        { url: '/real/v1/admin/root', method: 'GET', token: undefined, body: '' },
        {
          url: '/real/v1/admin/root',
          method: 'POST',
          token: undefined,
          body: JSON.stringify(claim),
        },
        { url: '/real/v1/admin/root', method: 'GET', token: claim.credential, body: '' },
        {
          url: '/other/v1/admin/root',
          method: 'POST',
          token: undefined,
          body: JSON.stringify(claim),
        },
      ]);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it('rejects credentialed requests over non-loopback HTTP', async () => {
    const endpoint = 'http://localhost.example';
    const requests: (string | URL | Request)[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      requests.push(input);
      return json(available);
    }) as typeof fetch;
    const gateway = createRootAdminGateway({ endpoint, fetchImpl });
    await expect(gateway.status()).resolves.toEqual(available);
    await expect(gateway.status(claim.credential)).rejects.toMatchObject({
      code: 'PEER_OUTBOUND_DENIED',
    });
    await expect(gateway.claim(claim)).rejects.toMatchObject({ code: 'PEER_OUTBOUND_DENIED' });
    const admin = createAdminGateway({
      endpoint,
      name: 'Test',
      auth: 'token',
      token: claim.credential,
      fetchImpl,
    });
    await expect(admin.listPeers()).rejects.toMatchObject({ code: 'PEER_OUTBOUND_DENIED' });
    expect(requests).toEqual([`${endpoint}/v1/admin/root`]);
  });

  it('validates node identity and keeps upstream error text out of responses', async () => {
    const endpoint = 'https://node.example';
    const fetchReturning = (response: Response) => (async () => response) as typeof fetch;
    await expect(
      getNodeDescriptor(endpoint, {
        fetchImpl: fetchReturning(
          json({ ...descriptorFor(peerKey, 'Node'), nodeId: otherKey.nodeId }),
        ),
      }),
    ).rejects.toMatchObject({ code: 'CATALOG_SIGNATURE_INVALID' });
    const gateway = (response: Response) =>
      createRootAdminGateway({ endpoint, fetchImpl: fetchReturning(response) });
    await expect(
      gateway(json({ ...claimed, nodeId: otherKey.nodeId })).claim(claim),
    ).rejects.toMatchObject({ code: 'AUDIENCE_MISMATCH' });
    await expect(gateway(json(available)).claim(claim)).rejects.toMatchObject({
      code: 'NODE_ROOT_CLAIM_UNAVAILABLE',
    });
    await expect(gateway(json(claimed)).status()).rejects.toMatchObject({
      code: 'PEER_UNREACHABLE',
    });
    await expect(
      gateway(json({ ...available, administrator: true })).status(claim.credential),
    ).rejects.toMatchObject({ code: 'PEER_UNREACHABLE' });
    await expect(gateway(new Response('No route', { status: 404 })).status()).rejects.toMatchObject(
      {
        code: 'NOT_FOUND',
      },
    );
    await expect(
      gateway(json({ ...available, extra: 'a'.repeat(4096) })).status(),
    ).rejects.toMatchObject({ code: 'PEER_UNREACHABLE' });
    const rejected = await gateway(
      json({ error: { code: 'UNAUTHENTICATED', message: claim.setupCode, details: claim } }, 401),
    )
      .claim(claim)
      .catch((error: unknown) => error);
    expect(rejected).toMatchObject({ code: 'UNAUTHENTICATED', details: undefined });
    expect(String(rejected)).not.toContain(claim.setupCode);
  });
});

describe('CommonsGateway malformed transports', () => {
  it('maps a body read failure and non-Error failures defensively', async () => {
    const badBody = newGateway(
      () =>
        ({
          ok: true,
          status: 200,
          text: async () => {
            throw new Error('body gone');
          },
        }) as unknown as Response,
    );
    await expect(badBody.gateway.manifest('peer', 'echo.echo', '1.0.0')).rejects.toMatchObject({
      code: 'PEER_UNREACHABLE',
    });

    const nonError = newGateway(
      () =>
        ({
          ok: true,
          status: 200,
          json: async () => Promise.reject('weird'),
        }) as unknown as Response,
    );
    await expect(nonError.gateway.descriptor('peer')).rejects.toMatchObject({
      code: 'PEER_UNREACHABLE',
      message: expect.stringContaining('unusable descriptor') as unknown as string,
    });
  });
});
