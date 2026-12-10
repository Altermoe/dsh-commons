/**
 * End-to-end coverage of the DSH Commons Host plugin.
 *
 * Two real Commons nodes run in-process on ephemeral ports, the plugin talks to
 * them through real HTTP (signed invocations and verified catalogs), and only
 * the DSH Host runtime is a fake recording context. No HTTP boundary is mocked.
 */
import type { NodeKeyPair } from '@dsh-commons/protocol';
import type { ParsedDshCommonsConfig } from '@dsh-commons/dsh-adapter';
import { capabilityToolName, CATALOG_TOOL_NAME } from '@dsh-commons/dsh-adapter';
import { apply, inject, name } from '@dsh-commons/dsh-plugin';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN_TOKEN,
  createGrant,
  manifestFor,
  publishCapability,
  registerPeer,
  startNode,
  type TestNode,
} from './helpers.ts';
import {
  FakeCredentialStore,
  FakeDsh,
  waitForCondition,
} from '../../plugins/dsh-plugin/src/testing/fake-dsh.ts';

const STATUS_PATH = '/api/dsh-commons/status';
const CATALOG_PATH = '/api/dsh-commons/catalog';
const TOOLS_PATH = '/api/dsh-commons/tools';
const INVOKE_PATH = '/api/dsh-commons/invoke';
const ADMIN_PATH = '/api/dsh-commons/admin';
const SECRETS_PATH = '/api/dsh-commons/secrets';
const SETTINGS_PATH = '/api/dsh-commons/settings';
const CONTROL_PATH = '/api/dsh-commons/control';
const ADMIN_TOKEN_KEY = 'DSH_COMMONS_ADMIN_TOKEN';
const MANAGED_ENV = [ADMIN_TOKEN_KEY, 'DSH_KEY_FILE', 'DSH_PRIVATE_KEY_JWK'] as const;

let pluginIdentity: NodeKeyPair;

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: { issues?: { path: string; message: string }[]; [key: string]: unknown };
  };
}

interface StatusBody {
  configured: boolean;
  identity?: { nodeId: string };
  subject?: string;
  node?: {
    alias: string;
    endpoint: string;
    nodeId?: string;
    name?: string;
    online: boolean;
    error?: string;
  };
  peers?: {
    alias: string;
    endpoint: string;
    nodeId?: string;
    name?: string;
    online: boolean;
    error?: string;
  }[];
  admin?: { enabled: boolean; tokenConfigured: boolean; writable: boolean };
  tools?: { catalog: string; autoEnable: string[] };
  limits?: { timeoutMs: number; envelopeTtlSeconds: number; maxOutputChars: number };
  version?: string;
  error?: { code: string; message: string; details?: unknown };
}

interface CatalogEntryView {
  manifest: { id: string; version: string; title: string };
}

interface CatalogBody {
  node: { alias: string; kind: string; endpoint: string; nodeId: string; name?: string };
  entries: CatalogEntryView[];
  dropped: { reason: string; signer: string; id?: string; version?: string }[];
  generatedAt?: string;
}

interface ManifestBody {
  node: { alias: string; kind: string; nodeId: string };
  manifest: { id: string; version: string; title: string };
  toolName: string;
}

interface ToolView {
  toolName: string;
  node: string;
  nodeId: string;
  capabilityId: string;
  version: string;
  title: string;
}

interface ToolListBody {
  tools: ToolView[];
  catalogTool: string;
}

interface InvokeSuccessBody {
  result:
    | {
        ok: true;
        status: number;
        response: {
          requestId: string;
          status: 'succeeded';
          providerId: string;
          output: Record<string, unknown>;
          durationMs: number;
        };
        attempts: number;
      }
    | {
        ok: false;
        status: number;
        error: { code: string; message: string; details?: unknown };
        attempts: number;
        retryable: boolean;
      };
}

interface GrantView {
  grantId: string;
  subject: string;
  capabilityId: string;
  scopes: string[];
  issuedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

interface SecretsStatusBody {
  key: string;
  configured: boolean;
  source?: string;
  writable: boolean;
}

let nodeA: TestNode;
let nodeB: TestNode;
let tamperProxy: { url: string; server: Server };
let keyFile: string;
let tempDir: string;
let mainHost: FakeDsh;

const savedEnv = new Map<string, string | undefined>();

function subjectOf(identity: NodeKeyPair): string {
  return `node:${identity.nodeId}`;
}

/** Raw plugin configuration pointing at the two real nodes. */
function pluginConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    identity: { keyFile },
    node: { alias: 'local', endpoint: nodeA.baseUrl },
    peers: [
      {
        alias: 'peer-b',
        endpoint: nodeB.baseUrl,
        nodeId: nodeB.nodeId,
        publicKeyJwk: nodeB.identity.publicKeyJwk,
      },
      {
        alias: 'tampered',
        endpoint: tamperProxy.url,
        nodeId: nodeB.nodeId,
        publicKeyJwk: nodeB.identity.publicKeyJwk,
      },
    ],
    ...overrides,
  };
}

async function applyPlugin(
  options: {
    config?: unknown;
    connection?: boolean;
    credentials?: FakeCredentialStore | false;
  } = {},
): Promise<FakeDsh> {
  const fake = new FakeDsh({
    ...(options.connection === undefined ? {} : { connection: options.connection }),
    ...(options.credentials === undefined ? {} : { credentials: options.credentials }),
  });
  await apply(fake.ctx, options.config);
  return fake;
}

function startSession(host: FakeDsh, sessionId: string): void {
  host.createAgent(sessionId);
  host.emitCreated(sessionId);
}

/** Call a `tools` route action with the given body. */
function toolsRequest(
  host: FakeDsh,
  body: Record<string, unknown>,
): Promise<{ status: number; body: unknown }> {
  return host.callJson(TOOLS_PATH, { method: 'POST', body });
}

function tamperingProxy(): void {
  const server = createServer((request, response) => {
    handleProxyRequest(request, response, nodeB.baseUrl).catch(() => {
      if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { code: 'PEER_UNREACHABLE' } }));
    });
  });
  tamperProxy = { url: '', server };
}

async function handleProxyRequest(
  request: IncomingMessage,
  response: import('node:http').ServerResponse,
  targetBaseUrl: string,
): Promise<void> {
  const url = new URL(request.url ?? '/', targetBaseUrl);
  const headers = new Headers();
  for (const [key, value] of Object.entries(request.headers)) {
    if (value === undefined) continue;
    if (key === 'host' || key === 'content-length') continue;
    headers.set(key, Array.isArray(value) ? value.join(',') : value);
  }
  const upstream = await fetch(url, { method: request.method ?? 'GET', headers });
  const contentType = upstream.headers.get('content-type') ?? 'application/json';
  if (request.method === 'GET' && (request.url ?? '').startsWith('/v1/catalog/capabilities')) {
    const catalog = (await upstream.json()) as {
      entries?: { manifest?: Record<string, unknown> }[];
    };
    for (const entry of catalog.entries ?? []) {
      if (entry.manifest === undefined) continue;
      // Flip one byte of signed content: the pinned key can no longer verify it.
      const title = entry.manifest['title'];
      entry.manifest['title'] = typeof title === 'string' ? `${title} (tampered)` : 'tampered';
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(catalog));
    return;
  }
  response.writeHead(upstream.status, { 'content-type': contentType });
  response.end(Buffer.from(await upstream.arrayBuffer()));
}

function listenProxy(): Promise<void> {
  const { server } = tamperProxy;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      tamperProxy.url = `http://127.0.0.1:${address.port}`;
      resolve();
    });
  });
}

beforeAll(async () => {
  for (const key of MANAGED_ENV) {
    savedEnv.set(key, process.env[key]);
    delete process.env[key];
  }

  nodeA = await startNode({ DSH_NODE_NAME: 'plugin-node-a' });
  nodeB = await startNode({ DSH_NODE_NAME: 'plugin-node-b' });
  // The plugin reuses the local node identity (ADR-0005): the local catalog is
  // signed by the same key the plugin signs outbound envelopes with.
  pluginIdentity = nodeA.identity;

  await publishCapability(
    nodeB,
    manifestFor('echo.echo', 'echo', ['echo.read'], {
      input: {
        mediaType: 'application/json',
        schema: {
          type: 'object',
          properties: { message: { type: 'string' } },
          required: ['message'],
          additionalProperties: false,
        },
      },
    }),
  );
  await publishCapability(nodeB, manifestFor('echo.secret', 'echo', ['secret.read']));
  await publishCapability(nodeA, manifestFor('local.ping', 'echo', ['local.read']));

  await registerPeer(nodeB, pluginIdentity, {
    endpoint: nodeA.baseUrl,
    name: 'dsh-plugin',
  });
  await createGrant(nodeB, {
    subject: subjectOf(pluginIdentity),
    capabilityId: 'echo.echo',
    scopes: ['echo.read'],
  });

  tempDir = await mkdtemp(join(tmpdir(), 'dsh-plugin-e2e-'));
  keyFile = join(tempDir, 'node-key.json');
  await writeFile(keyFile, JSON.stringify(pluginIdentity), { mode: 0o600 });

  tamperingProxy();
  await listenProxy();

  mainHost = await applyPlugin({
    config: pluginConfig({
      admin: { enabled: true, tokenKey: ADMIN_TOKEN_KEY },
      limits: { maxOutputChars: 4000 },
    }),
    credentials: new FakeCredentialStore({ [ADMIN_TOKEN_KEY]: ADMIN_TOKEN }),
  });
});

afterAll(async () => {
  mainHost?.dispose();
  await new Promise<void>((resolve, reject) => {
    if (tamperProxy?.server.listening !== true) {
      resolve();
      return;
    }
    tamperProxy.server.close((error) => (error === undefined ? resolve() : reject(error)));
  });
  await Promise.all([nodeA?.close(), nodeB?.close()]);
  if (tempDir !== undefined) await rm(tempDir, { recursive: true, force: true });
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('plugin contract', () => {
  it('exports the DSH host plugin surface', () => {
    expect(name).toBe('dsh-commons');
    expect(inject).toEqual([]);
  });
});

describe('configured startup', () => {
  it('registers the two global tools and every panel route', () => {
    expect([...mainHost.globalTools.keys()]).toEqual(['commons_control', CATALOG_TOOL_NAME]);
    expect(mainHost.routes.get(CONTROL_PATH)?.route.methods).toEqual(['GET', 'POST']);
    expect(mainHost.routes.get(CONTROL_PATH + '/decision')?.route.methods).toEqual(['POST']);
    expect(mainHost.routes.get(STATUS_PATH)?.route.methods).toEqual(['GET']);
    expect(mainHost.routes.get(CATALOG_PATH)?.route.methods).toEqual(['POST']);
    expect(mainHost.routes.get(TOOLS_PATH)?.route.methods).toEqual(['POST']);
    expect(mainHost.routes.get(INVOKE_PATH)?.route.methods).toEqual(['POST']);
    expect(mainHost.routes.get(ADMIN_PATH)?.route.methods).toEqual(['POST']);
    expect(mainHost.routes.get(ADMIN_PATH + '/nodes')?.route.methods).toEqual(['GET', 'POST']);
    expect(mainHost.routes.get(SECRETS_PATH)?.route.methods).toEqual(['GET', 'POST']);
  });

  it('reports identity, node health, admin state and limits on status', async () => {
    const { status, body } = await mainHost.callJson<StatusBody>(STATUS_PATH);
    expect(status).toBe(200);
    expect(body.configured).toBe(true);
    expect(body.identity?.nodeId).toBe(pluginIdentity.nodeId);
    expect(body.subject).toBe(subjectOf(pluginIdentity));
    expect(body.node).toMatchObject({ alias: 'local', endpoint: nodeA.baseUrl, online: true });
    expect(body.peers).toHaveLength(2);
    expect(body.peers?.[0]).toMatchObject({
      alias: 'peer-b',
      endpoint: nodeB.baseUrl,
      nodeId: nodeB.nodeId,
      online: true,
    });
    expect(body.admin).toEqual({ enabled: true, tokenConfigured: true, writable: true });
    expect(body.tools).toEqual({ catalog: CATALOG_TOOL_NAME, autoEnable: [] });
    expect(body.limits).toEqual({
      timeoutMs: 15_000,
      envelopeTtlSeconds: 60,
      maxOutputChars: 4000,
    });
    expect(typeof body.version).toBe('string');
    expect(JSON.stringify(body)).not.toContain(pluginIdentity.privateKeyJwk.d);
    expect(JSON.stringify(body)).not.toContain(ADMIN_TOKEN);
  });

  it('renders the verified catalog through the only default tool', async () => {
    const record = mainHost.globalTools.get(CATALOG_TOOL_NAME);
    expect(record).toBeDefined();
    const definition = record!.definition;
    const args = {};
    const value = await definition.execute(args, { signal: new AbortController().signal });
    const content = definition.output.render(args, value);
    const text = content.map((block) => block.text).join('\n');
    expect(text).toContain('echo.echo');
    expect(text).toContain('local.ping');
  });
});

describe('catalog routes', () => {
  it('lists the local node catalog', async () => {
    const { status, body } = await mainHost.callJson<CatalogBody>(CATALOG_PATH, {
      method: 'POST',
      body: { action: 'local' },
    });
    expect(status).toBe(200);
    expect(body.node).toMatchObject({ alias: 'local', kind: 'local', endpoint: nodeA.baseUrl });
    expect(body.entries.map((entry) => entry.manifest.id)).toEqual(['local.ping']);
    expect(body.dropped).toEqual([]);
  });

  it('lists a verified peer catalog', async () => {
    const { body } = await mainHost.callJson<CatalogBody>(CATALOG_PATH, {
      method: 'POST',
      body: { action: 'peer', node: 'peer-b' },
    });
    expect(body.node).toMatchObject({ alias: 'peer-b', kind: 'peer', nodeId: nodeB.nodeId });
    expect(body.entries.map((entry) => entry.manifest.id).sort()).toEqual([
      'echo.echo',
      'echo.secret',
    ]);
    expect(body.dropped).toEqual([]);
  });

  it('returns one manifest with the derived tool name', async () => {
    const { status, body } = await mainHost.callJson<ManifestBody>(CATALOG_PATH, {
      method: 'POST',
      body: { action: 'manifest', node: 'peer-b', capabilityId: 'echo.echo', version: '1.0.0' },
    });
    expect(status).toBe(200);
    expect(body.node).toMatchObject({ alias: 'peer-b', kind: 'peer', nodeId: nodeB.nodeId });
    expect(body.manifest.id).toBe('echo.echo');
    expect(body.toolName).toBe(
      capabilityToolName({ nodeAlias: 'peer-b', capabilityId: 'echo.echo' }),
    );
  });

  it('drops a tampered peer catalog entry instead of rendering it', async () => {
    const { status, body } = await mainHost.callJson<CatalogBody>(CATALOG_PATH, {
      method: 'POST',
      body: { action: 'peer', node: 'tampered' },
    });
    expect(status).toBe(200);
    expect(body.entries).toEqual([]);
    expect(body.dropped).toHaveLength(2);
    expect(body.dropped.map((entry) => entry.reason)).toEqual([
      'signature_invalid',
      'signature_invalid',
    ]);
  });

  it('rejects an unknown node alias and malformed bodies', async () => {
    const unknown = await mainHost.callJson<ErrorBody>(CATALOG_PATH, {
      method: 'POST',
      body: { action: 'peer', node: 'nope' },
    });
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('COMMONS_PLUGIN_UNKNOWN_NODE');

    const invalid = await mainHost.callJson<ErrorBody>(CATALOG_PATH, {
      method: 'POST',
      body: { action: 'local', extra: true },
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('BAD_REQUEST');
    expect(invalid.body.error.details?.issues?.length).toBeGreaterThan(0);

    const malformed = await mainHost.callJson<ErrorBody>(CATALOG_PATH, {
      method: 'POST',
      rawBody: 'not-json',
    });
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('BAD_REQUEST');
  });
});

describe('invoke route', () => {
  it('returns the real signed invocation result for a peer capability', async () => {
    const { status, body } = await mainHost.callJson<InvokeSuccessBody>(INVOKE_PATH, {
      method: 'POST',
      body: {
        node: 'peer-b',
        capabilityId: 'echo.echo',
        version: '1.0.0',
        input: { message: 'hello' },
      },
    });
    expect(status).toBe(200);
    expect(body.result.ok).toBe(true);
    if (body.result.ok) {
      expect(body.result.response.status).toBe('succeeded');
      expect(body.result.response.providerId).toBe('echo');
      expect(body.result.response.output).toMatchObject({
        echo: { message: 'hello' },
        subject: subjectOf(pluginIdentity),
        capability: 'echo.echo@1.0.0',
      });
      expect(typeof body.result.response.durationMs).toBe('number');
    }
  });

  it('surfaces NO_GRANT from the target node unchanged', async () => {
    const { status, body } = await mainHost.callJson<InvokeSuccessBody>(INVOKE_PATH, {
      method: 'POST',
      body: {
        node: 'peer-b',
        capabilityId: 'echo.secret',
        version: '1.0.0',
        input: {},
      },
    });
    expect(status).toBe(200);
    expect(body.result.ok).toBe(false);
    if (!body.result.ok) {
      expect(body.result.error.code).toBe('NO_GRANT');
      expect(body.result.status).toBe(403);
    }
    expect(JSON.stringify(body)).toContain('NO_GRANT');
  });

  it('refuses to invoke the local node alias and unknown peers', async () => {
    const local = await mainHost.callJson<ErrorBody>(INVOKE_PATH, {
      method: 'POST',
      body: { node: 'local', capabilityId: 'local.ping', version: '1.0.0', input: {} },
    });
    expect(local.status).toBe(400);
    expect(local.body.error.code).toBe('COMMONS_PLUGIN_LOCAL_NOT_INVOCABLE');

    const unknown = await mainHost.callJson<ErrorBody>(INVOKE_PATH, {
      method: 'POST',
      body: { node: 'nope', capabilityId: 'echo.echo', version: '1.0.0', input: {} },
    });
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('COMMONS_PLUGIN_UNKNOWN_NODE');
  });

  it('rejects a body without capability input', async () => {
    const missing = await mainHost.callJson<ErrorBody>(INVOKE_PATH, {
      method: 'POST',
      body: { node: 'peer-b', capabilityId: 'echo.echo', version: '1.0.0' },
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('BAD_REQUEST');
  });
});

describe('session-scoped capability tools', () => {
  const sessionId = 'session-enable';
  const expectedToolName = capabilityToolName({ nodeAlias: 'peer-b', capabilityId: 'echo.echo' });

  it('registers the tool only after an explicit enable for a live session', async () => {
    startSession(mainHost, sessionId);
    const agent = mainHost.agent(sessionId)!;
    expect(agent.tools.size).toBe(0);

    const enabled = await toolsRequest(mainHost, {
      action: 'enable',
      sessionId,
      node: 'peer-b',
      capabilityId: 'echo.echo',
      version: '1.0.0',
    });
    expect(enabled.status).toBe(200);
    const tool = (enabled.body as { tool: ToolView }).tool;
    expect(tool.toolName).toBe(expectedToolName);
    expect(tool).toMatchObject({
      node: 'peer-b',
      nodeId: nodeB.nodeId,
      capabilityId: 'echo.echo',
      version: '1.0.0',
      title: 'Capability echo.echo',
    });

    const record = agent.tools.get(expectedToolName);
    expect(record).toBeDefined();
    expect(record!.definition.name).toBe(expectedToolName);
    expect(record!.definition.description).toContain('echo.echo');
    const parameters = record!.definition.parameters as {
      type?: string;
      properties?: Record<string, unknown>;
      required?: string[];
    };
    expect(parameters.type).toBe('object');
    expect(parameters.properties).toHaveProperty('message');
    expect(parameters.required).toContain('message');

    const listed = await toolsRequest(mainHost, { action: 'list', sessionId });
    const list = listed.body as ToolListBody;
    expect(list.catalogTool).toBe(CATALOG_TOOL_NAME);
    expect(list.tools.map((entry) => entry.toolName)).toEqual([expectedToolName]);

    const again = await toolsRequest(mainHost, {
      action: 'enable',
      sessionId,
      node: 'peer-b',
      capabilityId: 'echo.echo',
      version: '1.0.0',
    });
    expect(again.status).toBe(200);
    expect((again.body as { tool: ToolView }).tool.toolName).toBe(expectedToolName);
    expect(agent.tools.size).toBe(1);
  });

  it('executes the enabled tool against the real node', async () => {
    const agent = mainHost.agent(sessionId)!;
    const definition = agent.tools.get(expectedToolName)!.definition;
    const args = { message: 'hello from tool' };
    const value = await definition.execute(args, { signal: new AbortController().signal });
    const content = definition.output.render(args, value);
    const text = content.map((block) => block.text).join('\n');
    expect(text).toContain('hello from tool');
    expect(text).toContain(subjectOf(pluginIdentity));
  });

  it('releases the tool on disable and reports unknown tools', async () => {
    const record = mainHost.agent(sessionId)!.tools.get(expectedToolName)!;
    const disabled = await toolsRequest(mainHost, {
      action: 'disable',
      sessionId,
      toolName: expectedToolName,
    });
    expect(disabled.status).toBe(200);
    expect(disabled.body).toEqual({ removed: true, toolName: expectedToolName });
    expect(record.disposed).toBe(true);
    expect(mainHost.agent(sessionId)!.tools.size).toBe(0);

    const listed = await toolsRequest(mainHost, { action: 'list', sessionId });
    expect((listed.body as ToolListBody).tools).toEqual([]);

    const unknown = await mainHost.callJson<ErrorBody>(TOOLS_PATH, {
      method: 'POST',
      body: { action: 'disable', sessionId, toolName: expectedToolName },
    });
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('COMMONS_PLUGIN_TOOL_UNKNOWN');
  });

  it('rejects enabling a capability for a session without a live agent', async () => {
    const { status, body } = await mainHost.callJson<ErrorBody>(TOOLS_PATH, {
      method: 'POST',
      body: {
        action: 'enable',
        sessionId: 'no-live-agent',
        node: 'peer-b',
        capabilityId: 'echo.echo',
        version: '1.0.0',
      },
    });
    expect(status).toBe(409);
    expect(body.error.code).toBe('COMMONS_PLUGIN_SESSION_NOT_LIVE');
  });

  it('drops a session enablement when its agent is disposed', async () => {
    const disposedSession = 'session-disposed';
    startSession(mainHost, disposedSession);
    const enabled = await toolsRequest(mainHost, {
      action: 'enable',
      sessionId: disposedSession,
      node: 'peer-b',
      capabilityId: 'echo.echo',
      version: '1.0.0',
    });
    expect(enabled.status).toBe(200);
    const record = mainHost.agent(disposedSession)!.tools.get(expectedToolName)!;
    mainHost.emitDisposed(disposedSession);
    expect(record.disposed).toBe(true);
    expect(mainHost.agent(disposedSession)).toBeUndefined();

    const listed = await toolsRequest(mainHost, { action: 'list', sessionId: disposedSession });
    expect((listed.body as ToolListBody).tools).toEqual([]);
  });

  it('applies tools.autoEnable to agents created after startup', async () => {
    const host = await applyPlugin({
      config: pluginConfig({ tools: { autoEnable: ['peer-b/echo.echo@1.0.0'] } }),
    });
    try {
      startSession(host, 'session-auto');
      const agent = host.agent('session-auto')!;
      await waitForCondition(
        () => agent.tools.get(expectedToolName),
        'auto-enabled capability tool',
      );
      expect(agent.tools.get(expectedToolName)?.definition.name).toBe(expectedToolName);
    } finally {
      host.dispose();
    }
  });

  it('releases every session tool when the plugin unloads', async () => {
    const host = await applyPlugin({ config: pluginConfig() });
    startSession(host, 'session-unload');
    const agent = host.agent('session-unload')!;
    const enabled = await toolsRequest(host, {
      action: 'enable',
      sessionId: 'session-unload',
      node: 'peer-b',
      capabilityId: 'echo.echo',
      version: '1.0.0',
    });
    expect(enabled.status).toBe(200);
    const toolRecord = agent.tools.get(expectedToolName)!;
    const catalogRecord = host.globalTools.get(CATALOG_TOOL_NAME)!;

    host.dispose();

    expect(toolRecord.disposed).toBe(true);
    expect(catalogRecord.disposed).toBe(true);
    expect(agent.tools.size).toBe(0);
    expect(host.toolRegistrations.every((record) => record.disposed)).toBe(true);
    expect(host.routes.size).toBe(0);
  });
});

describe('admin routes', () => {
  it('keeps connection and root setup routes available when legacy admin mode is off', async () => {
    const host = await applyPlugin({ config: pluginConfig() });
    try {
      expect(host.hasRoute(ADMIN_PATH)).toBe(false);
      expect(host.hasRoute(ADMIN_PATH + '/nodes')).toBe(true);
      expect(host.hasRoute(ADMIN_PATH + '/root')).toBe(true);
      const response = await host.callJson<ErrorBody>(ADMIN_PATH, {
        method: 'POST',
        body: { action: 'grants.list' },
      });
      expect(response.status).toBe(404);
    } finally {
      host.dispose();
    }
  });

  it('returns ADMIN_DISABLED with a setup hint when the token is missing', async () => {
    const host = await applyPlugin({
      config: pluginConfig({ admin: { enabled: true, tokenKey: ADMIN_TOKEN_KEY } }),
      credentials: new FakeCredentialStore(),
    });
    try {
      expect(host.hasRoute(ADMIN_PATH)).toBe(true);
      const { status, body } = await host.callJson<ErrorBody>(ADMIN_PATH, {
        method: 'POST',
        body: { action: 'grants.list' },
      });
      expect(status).toBe(403);
      expect(body.error.code).toBe('COMMONS_PLUGIN_ADMIN_DISABLED');
      expect(body.error.message).toContain(ADMIN_TOKEN_KEY);

      const statusBody = (await host.callJson<StatusBody>(STATUS_PATH)).body;
      expect(statusBody.admin).toEqual({
        enabled: true,
        tokenConfigured: false,
        writable: true,
      });
    } finally {
      host.dispose();
    }
  });

  it('round-trips grants and reads the audit list through the local node', async () => {
    const created = await mainHost.callJson<{ grant: GrantView }>(ADMIN_PATH, {
      method: 'POST',
      body: {
        action: 'grants.create',
        subject: subjectOf(pluginIdentity),
        capabilityId: 'local.ping',
        scopes: ['local.read'],
      },
    });
    expect(created.status).toBe(200);
    expect(created.body.grant).toMatchObject({
      subject: subjectOf(pluginIdentity),
      capabilityId: 'local.ping',
      scopes: ['local.read'],
    });
    const grantId = created.body.grant.grantId;
    expect(grantId.length).toBeGreaterThan(0);

    const listed = await mainHost.callJson<{ grants: GrantView[] }>(ADMIN_PATH, {
      method: 'POST',
      body: { action: 'grants.list' },
    });
    expect(listed.status).toBe(200);
    expect(listed.body.grants.map((grant) => grant.grantId)).toContain(grantId);

    const audit = await mainHost.callJson<{ invocations: unknown[] }>(ADMIN_PATH, {
      method: 'POST',
      body: { action: 'audit.list' },
    });
    expect(audit.status).toBe(200);
    expect(Array.isArray(audit.body.invocations)).toBe(true);

    const peers = await mainHost.callJson<{ peers: unknown[] }>(ADMIN_PATH, {
      method: 'POST',
      body: { action: 'peers.list' },
    });
    expect(peers.status).toBe(200);
    expect(Array.isArray(peers.body.peers)).toBe(true);

    const revoked = await mainHost.callJson<{ grant: { grantId: string; revokedAt: string } }>(
      ADMIN_PATH,
      { method: 'POST', body: { action: 'grants.revoke', grantId } },
    );
    expect(revoked.status).toBe(200);
    expect(revoked.body.grant.grantId).toBe(grantId);
    expect(typeof revoked.body.grant.revokedAt).toBe('string');
  });

  it('only applies local management actions to the address shown in the panel', async () => {
    const list = (localEndpoint: string) =>
      mainHost.callJson(ADMIN_PATH, {
        method: 'POST',
        body: { action: 'grants.list', target: { localEndpoint } },
      });
    expect((await list(nodeA.baseUrl)).status).toBe(200);
    expect(await list(nodeB.baseUrl)).toMatchObject({
      status: 409,
      body: { error: { code: 'COMMONS_PLUGIN_SETTINGS_CONFLICT' } },
    });
  });

  it('rejects malformed admin actions', async () => {
    const invalid = await mainHost.callJson<ErrorBody>(ADMIN_PATH, {
      method: 'POST',
      body: { action: 'grants.create', subject: 'nobody', capabilityId: 'local.ping', scopes: [] },
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('BAD_REQUEST');

    const unknownAction = await mainHost.callJson<ErrorBody>(ADMIN_PATH, {
      method: 'POST',
      body: { action: 'grants.nuke' },
    });
    expect(unknownAction.status).toBe(400);
    expect(unknownAction.body.error.code).toBe('BAD_REQUEST');
  });
});

describe('secrets routes', () => {
  it('reports the admin token state without exposing the value', async () => {
    const { status, body } = await mainHost.callJson<SecretsStatusBody>(SECRETS_PATH);
    expect(status).toBe(200);
    expect(body).toEqual({
      key: ADMIN_TOKEN_KEY,
      configured: true,
      source: 'credential',
      writable: true,
    });
    expect(JSON.stringify(body)).not.toContain(ADMIN_TOKEN);
  });

  it('writes and clears the admin token through the credential store', async () => {
    const host = await applyPlugin({
      config: pluginConfig({ admin: { enabled: true, tokenKey: ADMIN_TOKEN_KEY } }),
      credentials: new FakeCredentialStore(),
    });
    try {
      const before = (await host.callJson<SecretsStatusBody>(SECRETS_PATH)).body;
      expect(before).toEqual({
        key: ADMIN_TOKEN_KEY,
        configured: false,
        writable: true,
      });

      const written = await host.callJson<SecretsStatusBody>(SECRETS_PATH, {
        method: 'POST',
        body: { value: ADMIN_TOKEN },
      });
      expect(written.status).toBe(200);
      expect(written.body).toEqual({
        key: ADMIN_TOKEN_KEY,
        configured: true,
        source: 'credential',
        writable: true,
      });
      expect(JSON.stringify(written.body)).not.toContain(ADMIN_TOKEN);
      expect(host.credentials?.values.get(ADMIN_TOKEN_KEY)).toBe(ADMIN_TOKEN);

      // The freshly written token must be picked up by the admin route.
      const admin = await host.callJson<{ grants: unknown[] }>(ADMIN_PATH, {
        method: 'POST',
        body: { action: 'grants.list' },
      });
      expect(admin.status).toBe(200);
      expect(Array.isArray(admin.body.grants)).toBe(true);

      const cleared = await host.callJson<SecretsStatusBody>(SECRETS_PATH, {
        method: 'POST',
        body: { clear: true },
      });
      expect(cleared.status).toBe(200);
      expect(cleared.body.configured).toBe(false);
      expect(host.credentials?.values.has(ADMIN_TOKEN_KEY)).toBe(false);

      const afterClear = await host.callJson<ErrorBody>(ADMIN_PATH, {
        method: 'POST',
        body: { action: 'grants.list' },
      });
      expect(afterClear.status).toBe(403);
      expect(afterClear.body.error.code).toBe('COMMONS_PLUGIN_ADMIN_DISABLED');
    } finally {
      host.dispose();
    }
  });

  it('rejects ambiguous secret writes', async () => {
    const both = await mainHost.callJson<ErrorBody>(SECRETS_PATH, {
      method: 'POST',
      body: { value: ADMIN_TOKEN, clear: true },
    });
    expect(both.status).toBe(400);
    expect(both.body.error.code).toBe('BAD_REQUEST');

    const wrongKey = await mainHost.callJson<ErrorBody>(SECRETS_PATH, {
      method: 'POST',
      body: { key: 'OTHER_TOKEN', value: ADMIN_TOKEN },
    });
    expect(wrongKey.status).toBe(400);
    expect(wrongKey.body.error.code).toBe('BAD_REQUEST');
  });

  it('reports environment tokens and refuses writes without a credential store', async () => {
    process.env[ADMIN_TOKEN_KEY] = ADMIN_TOKEN;
    const host = await applyPlugin({
      config: pluginConfig({ admin: { enabled: true, tokenKey: ADMIN_TOKEN_KEY } }),
      credentials: false,
    });
    try {
      const status = (await host.callJson<SecretsStatusBody>(SECRETS_PATH)).body;
      expect(status).toEqual({
        key: ADMIN_TOKEN_KEY,
        configured: true,
        source: 'environment',
        writable: false,
      });

      const write = await host.callJson<ErrorBody>(SECRETS_PATH, {
        method: 'POST',
        body: { value: 'new-token' },
      });
      expect(write.status).toBe(503);
      expect(write.body.error.code).toBe('COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE');
    } finally {
      delete process.env[ADMIN_TOKEN_KEY];
      host.dispose();
    }
  });
});

describe('plugin settings routes', () => {
  type Snapshot = {
    revision: string;
    writable: boolean;
    config: ParsedDshCommonsConfig;
    invalid?: boolean;
  };

  it('repairs a profile with a bad environment, validates before writing and rejects stale edits', async () => {
    const entry = {
      options: {
        config: { community: { enabled: true }, extra: 'obsolete-test-value' } as Record<
          string,
          unknown
        >,
      },
    };
    const editor = {
      entries: () => [entry],
      edit: async (
        selected: typeof entry,
        change: (current: Record<string, unknown>) => Record<string, unknown>,
      ) => {
        expect(selected).toBe(entry);
        entry.options.config = change(entry.options.config);
      },
    };
    const mount = async () => {
      const host = new FakeDsh();
      await apply(
        {
          ...host.ctx,
          fiber: { entry },
          get: (key) => (key === 'configEditor' ? editor : host.ctx.get(key)),
        },
        entry.options.config,
      );
      return host;
    };
    process.env.DSH_PRIVATE_KEY_JWK = 'invalid-private-environment-fixture';
    let host = await mount();
    try {
      const initial = (await host.callJson<Snapshot>(SETTINGS_PATH)).body;
      expect(initial).toMatchObject({
        writable: true,
        invalid: true,
        config: { identity: {}, community: { enabled: true } },
      });
      expect(JSON.stringify(initial)).not.toContain('obsolete-test-value');
      expect(JSON.stringify(initial)).not.toContain('invalid-private-environment-fixture');
      const write = (revision: string, config: unknown) =>
        host.callJson<ErrorBody>(SETTINGS_PATH, { method: 'POST', body: { revision, config } });
      const broken = await write(initial.revision, {
        identity: { keyFile: join(tempDir, 'unreadable') },
      });
      expect(broken.body.error.code).toBe('COMMONS_PLUGIN_KEY_UNAVAILABLE');
      expect(
        (await write(initial.revision, { peers: [{ alias: 'invalid' }] })).body.error.code,
      ).toBe('BAD_REQUEST');
      expect((await host.callJson<Snapshot>(SETTINGS_PATH)).body.revision).toBe(initial.revision);
      const result = await write(initial.revision, pluginConfig({ subject: 'user:alice' }));
      expect(result.status).toBe(200);
      expect(JSON.stringify(entry.options.config)).not.toContain(pluginIdentity.privateKeyJwk.d);
      const conflict = await write(initial.revision, {});
      expect(conflict.status).toBe(409);
      expect(conflict.body.error.code).toBe('COMMONS_PLUGIN_SETTINGS_CONFLICT');
      host.dispose();
      host = await mount();
      expect((await host.callJson(STATUS_PATH)).body).toMatchObject({
        configured: true,
        subject: 'user:alice',
        identity: { nodeId: pluginIdentity.nodeId },
      });
      expect(host.globalTools.has(CATALOG_TOOL_NAME)).toBe(true);
      const saved = await host.callJson<Snapshot>(SETTINGS_PATH);
      expect(saved.body.config.peers[0]?.publicKeyJwk).toEqual(nodeB.identity.publicKeyJwk);
      expect(JSON.stringify(saved.body)).not.toContain(pluginIdentity.privateKeyJwk.d);
    } finally {
      delete process.env.DSH_PRIVATE_KEY_JWK;
      host.dispose();
    }
  });

  it('reports an unavailable profile editor without affecting the current configuration', async () => {
    const snapshot = (await mainHost.callJson<Snapshot>(SETTINGS_PATH)).body;
    expect(snapshot.writable).toBe(false);
    const write = await mainHost.callJson<ErrorBody>(SETTINGS_PATH, {
      method: 'POST',
      body: { revision: snapshot.revision, config: {} },
    });
    expect(write.status).toBe(503);
    expect(write.body.error.code).toBe('COMMONS_PLUGIN_SETTINGS_UNAVAILABLE');
    expect((await mainHost.callJson<Snapshot>(SETTINGS_PATH)).body.revision).toBe(
      snapshot.revision,
    );
  });

  it('retries a repaired key file on an unchanged save and installs tools only once', async () => {
    const path = join(tempDir, 'repairable-key.json');
    await writeFile(path, 'invalid', { mode: 0o600 });
    const config = { identity: { keyFile: path } };
    const entry = { options: { config } };
    const editor = {
      entries: () => [entry],
      edit: async (_entry: unknown, change: (raw: typeof config) => unknown) => {
        expect(change(config)).toEqual(config);
      },
    };
    const host = new FakeDsh();
    try {
      await apply(
        {
          ...host.ctx,
          fiber: { entry },
          get: (key) => (key === 'configEditor' ? editor : host.ctx.get(key)),
        },
        config,
      );
      expect([...host.globalTools.keys()]).toEqual(['commons_control']);
      expect((await host.callJson(STATUS_PATH)).body).toMatchObject({
        configured: false,
        error: { code: 'COMMONS_PLUGIN_KEY_UNAVAILABLE' },
      });
      const snapshot = (await host.callJson<Snapshot>(SETTINGS_PATH)).body;
      await writeFile(path, JSON.stringify(pluginIdentity), { mode: 0o600 });
      const save = () =>
        host.callJson(SETTINGS_PATH, {
          method: 'POST',
          body: { config: snapshot.config, revision: snapshot.revision },
        });
      const results = await Promise.all([save(), save()]);
      expect(results.map((result) => result.status)).toEqual([200, 200]);
      const status = (await host.callJson<StatusBody>(STATUS_PATH)).body;
      expect(status.identity?.nodeId).toBe(pluginIdentity.nodeId);
      expect(status.error).toBeUndefined();
      expect(host.toolRegistrations.map((tool) => tool.name)).toEqual([
        'commons_control',
        CATALOG_TOOL_NAME,
      ]);
    } finally {
      host.dispose();
    }
  });
});

describe('tolerant startup', () => {
  it('opens the community with no environment, exposes settings and keeps signing tools disabled', async () => {
    const host = await applyPlugin({ config: undefined });
    try {
      expect([...host.globalTools.keys()]).toEqual(['commons_control']);
      const status = await host.callJson<StatusBody>(STATUS_PATH);
      expect(status.status).toBe(200);
      expect(status.body.configured).toBe(false);
      expect(status.body.error).toBeUndefined();
      expect((await host.callJson(STATUS_PATH + '?imVersion=1')).body).toMatchObject({
        community: { features: { version: 1 }, discovery: { accounts: [] } },
      });
      expect((await host.callJson(SETTINGS_PATH)).body).toMatchObject({
        config: { identity: {}, community: { enabled: true } },
        writable: false,
      });

      expect(host.hasRoute(CATALOG_PATH)).toBe(true);
      expect(host.hasRoute(TOOLS_PATH)).toBe(true);
      expect(host.hasRoute(INVOKE_PATH)).toBe(true);
      expect(host.hasRoute(SECRETS_PATH)).toBe(true);
      expect(host.hasRoute(ADMIN_PATH)).toBe(false);
      expect(host.hasRoute(ADMIN_PATH + '/nodes')).toBe(true);
      expect(host.hasRoute(ADMIN_PATH + '/root')).toBe(true);

      const requests: [string, Record<string, unknown>][] = [
        [CATALOG_PATH, { action: 'local' }],
        [TOOLS_PATH, { action: 'list', sessionId: 'session' }],
        [INVOKE_PATH, { node: 'peer-b', capabilityId: 'echo.echo', version: '1.0.0', input: {} }],
      ];
      for (const [path, requestBody] of requests) {
        const response = await host.callJson<ErrorBody>(path, {
          method: 'POST',
          body: requestBody,
        });
        expect(response.status).toBeGreaterThanOrEqual(400);
        expect(response.body.error.code).toBe('COMMONS_PLUGIN_NOT_CONFIGURED');
      }

      const secrets = await host.callJson<SecretsStatusBody>(SECRETS_PATH);
      expect(secrets.status).toBe(200);
      expect(secrets.body).toMatchObject({
        configured: false,
        writable: true,
        key: ADMIN_TOKEN_KEY,
      });
    } finally {
      host.dispose();
    }
  });

  it('reports invalid configuration issues without crashing', async () => {
    const host = await applyPlugin({
      config: { identity: { keyFile }, peers: [{ alias: 'x' }] },
    });
    try {
      expect([...host.globalTools.keys()]).toEqual(['commons_control']);
      const status = (await host.callJson<StatusBody>(STATUS_PATH)).body;
      expect(status.configured).toBe(false);
      expect(status.error?.code).toBe('COMMONS_PLUGIN_CONFIG_INVALID');
      const issues = (status.error?.details as { issues?: unknown[] } | undefined)?.issues;
      expect(Array.isArray(issues)).toBe(true);
      expect(issues?.length).toBeGreaterThan(0);
      expect((await host.callJson(STATUS_PATH + '?imVersion=1')).body).toHaveProperty(
        'community.discovery',
      );
    } finally {
      host.dispose();
    }
  });

  it('reports an unreadable key file as a startup error', async () => {
    const host = await applyPlugin({
      config: { identity: { keyFile: join(tempDir, 'missing-key.json') } },
    });
    try {
      expect([...host.globalTools.keys()]).toEqual(['commons_control']);
      const status = (await host.callJson<StatusBody>(STATUS_PATH)).body;
      expect(status.configured).toBe(false);
      expect(status.error?.code).toBe('COMMONS_PLUGIN_KEY_UNAVAILABLE');
      expect((await host.callJson(STATUS_PATH + '?imVersion=1')).body).toHaveProperty(
        'community.discovery',
      );
    } finally {
      host.dispose();
    }
  });

  it('keeps the panel available in profiles without agent registries or credentials', async () => {
    const host = new FakeDsh({ agentServices: false, credentials: false });
    try {
      await apply(host.ctx, pluginConfig());
      expect(host.globalTools.size).toBe(0);
      expect((await host.callJson(STATUS_PATH + '?imVersion=1')).body).toMatchObject({
        configured: true,
        community: { discovery: { canSignIn: false } },
      });
      expect((await host.callJson(SETTINGS_PATH)).status).toBe(200);
    } finally {
      host.dispose();
    }
  });

  it('isolates invalid community settings from capability tools and an explicit opt-out from the panel', async () => {
    for (const community of [{ enabled: 'broken' }, { enabled: false }]) {
      const host = await applyPlugin({ config: pluginConfig({ community }) });
      try {
        const result = await host.callJson<Record<string, unknown>>(STATUS_PATH + '?imVersion=1');
        expect(result.body.configured).toBe(true);
        expect(result.body.community).toBeUndefined();
        if (community.enabled === 'broken')
          expect(result.body.communityError).toMatchObject({
            code: 'COMMONS_PLUGIN_CONFIG_INVALID',
          });
        expect(host.globalTools.has(CATALOG_TOOL_NAME)).toBe(true);
        expect(host.hasRoute('/api/dsh-commons/im/command')).toBe(false);
        expect(host.hasRoute(SETTINGS_PATH)).toBe(true);
      } finally {
        host.dispose();
      }
    }
  });

  it('returns the first community snapshot while a capability node is still answering', async () => {
    let release!: () => void;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    const server = createServer((_req, res) => {
      void gate.then(() => {
        res.writeHead(503);
        res.end();
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const host = await applyPlugin({
      config: {
        identity: { keyFile },
        node: { endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}` },
      },
    });
    const timer = setTimeout(release, 3_000);
    try {
      const first = await host.callJson(STATUS_PATH + '?imVersion=1&health=cached');
      expect(first.body).toMatchObject({
        configured: true,
        healthPending: true,
        community: { features: { version: 1 } },
      });
      release();
      expect((await host.callJson(STATUS_PATH)).body).toMatchObject({ node: { online: false } });
    } finally {
      clearTimeout(timer);
      release();
      host.dispose();
      await new Promise<void>((done) => server.close(() => done()));
    }
  });

  it('keeps tools working but warns when the panel bridge is missing', async () => {
    const host = await applyPlugin({ config: pluginConfig(), connection: false });
    try {
      expect([...host.globalTools.keys()]).toEqual(['commons_control', CATALOG_TOOL_NAME]);
      expect(host.routes.size).toBe(0);
      expect(
        host.logs.some((entry) => entry.message.includes('COMMONS_PLUGIN_PANEL_UNAVAILABLE')),
      ).toBe(true);
    } finally {
      host.dispose();
    }
  });
});

describe('owner control', () => {
  it('publishes the same status through the owner panel and agent and denies delegated turns', async () => {
    const tool = mainHost.globalTools.get('commons_control')!.definition;
    const args = { action: 'status.read' };
    const signal = new AbortController().signal;
    const execute = (principal?: object) => {
      const events = [
        { type: 'turn/start' },
        { type: 'user/message', data: { source: { kind: 'user', principal } } },
      ];
      const context = {
        signal,
        agent: { session: { seq: events.length, eventAt: (i: number) => events[i] } },
      };
      return tool.execute(args, context);
    };
    const panel = await mainHost.callJson(CONTROL_PATH, { method: 'POST', body: args });
    expect(panel.body).toMatchObject({
      state: 'succeeded',
      result: { node: { configured: true }, credential: { configured: true } },
    });
    expect(JSON.parse(JSON.stringify(await execute()))).toEqual(panel.body);
    expect(await execute({ kind: 'api-key' })).toMatchObject({
      state: 'failed',
      error: { code: 'FORBIDDEN' },
    });
    expect(await tool.execute(args, { signal })).toMatchObject({
      state: 'failed',
      error: { code: 'FORBIDDEN' },
    });
  });

  it('checks a node identity before storing configuration through the control route', async () => {
    const entry = { options: { config: {} } };
    const editor = {
      entries: () => [entry],
      edit: async (_entry: unknown, change: (raw: object) => object) => {
        entry.options.config = change(entry.options.config);
      },
    };
    const host = new FakeDsh();
    try {
      await apply(
        {
          ...host.ctx,
          fiber: { entry },
          get: (key) => (key === 'configEditor' ? editor : host.ctx.get(key)),
        },
        entry.options.config,
      );
      const initial = (await host.callJson<Snapshot>(SETTINGS_PATH)).body;
      const connect = async (endpoint: string, path = keyFile) => {
        const { body } = await host.callJson<{ id: string }>(CONTROL_PATH, {
          method: 'POST',
          body: {
            action: 'node.connect',
            input: { endpoint, keyFile: path, revision: initial.revision },
          },
        });
        return (
          await host.callJson(CONTROL_PATH + '/decision', {
            method: 'POST',
            body: { id: body.id, decision: 'confirm' },
          })
        ).body;
      };
      expect(await connect(nodeB.baseUrl)).toMatchObject({
        operation: { state: 'failed', error: { code: 'CATALOG_SIGNATURE_INVALID' } },
      });
      expect(await connect(nodeA.baseUrl, join(tempDir, 'missing-control-key.json'))).toMatchObject(
        {
          operation: { state: 'failed', error: { code: 'COMMONS_PLUGIN_KEY_UNAVAILABLE' } },
        },
      );
      expect((await host.callJson<Snapshot>(SETTINGS_PATH)).body.revision).toBe(initial.revision);
      expect(await connect(nodeA.baseUrl)).toMatchObject({
        operation: {
          state: 'succeeded',
          result: { online: true, nodeId: pluginIdentity.nodeId, revision: expect.any(String) },
        },
      });
      expect((await host.callJson<Snapshot>(SETTINGS_PATH)).body.config).toMatchObject({
        identity: { keyFile },
        node: { endpoint: nodeA.baseUrl, alias: 'local' },
      });
    } finally {
      host.dispose();
    }
  });
});
