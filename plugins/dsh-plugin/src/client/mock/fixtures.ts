/**
 * In-memory fixtures for the experience-first preview.
 *
 * This module is deliberately NOT reachable from `src/client/index.tsx`, so it
 * is never inlined into the shipped `client.js`. It implements the same route
 * shapes as the Host half (see `tests/e2e/dsh-plugin.spec.ts`) so that moving
 * from preview to live verification changes the transport, not the UI.
 *
 * No backend, no network, no keys. Data is synthetic and clearly labelled in
 * the preview chrome.
 * @module
 */
import type {
  AdminPayload,
  AuditRecord,
  CatalogEntry,
  DroppedEntry,
  GrantRecord,
  ManagedNode,
  Manifest,
  NodeHealth,
  PeerRecord,
  StatusPayload,
  ToolEntry,
  Transport,
  TransportResponse,
} from '../types.js';
import { DISCOVERY_USER } from './discovery-fixtures.js';
import type { MockSourceResponse } from './discovery-fixtures.js';
import { MockImError } from './im-error.js';
import { createImPreview } from './im-preview.js';
import { createMockCommunity } from './im-store.js';
import type { MockCommunity } from './im-store.js';
import type { GuideUpdate } from '../../onboarding.js';

/** Read one untrusted body field as text without Object's default stringification. */
function field(body: Record<string, unknown>, key: string, fallback = ''): string {
  const value = body[key];
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
}

/** Fixed clock keeps timestamps stable across renders and screenshots. */
const NOW = Date.parse('2026-11-18T10:30:00+08:00');
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();

/** Node aliases used by every route. */
export const LOCAL_ALIAS = 'local';
export const PEER_ALIAS = 'peer-b';
export const OFFLINE_ALIAS = 'archive';

/**
 * UI states the developer preview can force. They are preview-only concepts:
 * the shipped panel never sees them, and the Host contract is unchanged.
 */
export type PreviewScenario =
  | 'ready'
  | 'mvp'
  | 'discovery'
  | 'nocommunity'
  | 'skeleton'
  | 'slow'
  | 'empty'
  | 'error'
  | 'offline'
  | 'unconfigured'
  | 'operator'
  | 'nonoperator';

/** Transport tuning for one preview mount. */
export interface MockTransportOptions {
  scenario?: PreviewScenario;
  /** Use the negotiated Host snapshot and on-demand reads. */
  contract?: 'v1';
  /** Per-route latency in ms; `slow` overrides it with a 2.4s round trip. */
  delayMs?: number;
  /** Bind this transport to an actor in the shared preview. */
  identityId?: string;
  /** Independent DSH client within the shared preview run. */
  clientId?: string;
}

/** Health view shared by status and the target picker. */
const NODES: NodeHealth[] = [
  {
    alias: LOCAL_ALIAS,
    name: 'This device',
    endpoint: 'http://127.0.0.1:8080',
    online: true,
    local: true,
  },
  {
    alias: PEER_ALIAS,
    name: 'Research cluster',
    endpoint: 'https://node-b.internal:8443',
    online: true,
  },
  {
    alias: OFFLINE_ALIAS,
    name: 'Archive (cold)',
    endpoint: 'https://archive.internal:8443',
    online: false,
    error: 'connect ETIMEDOUT',
  },
];

/** Peer-health override for the `offline` scenario; the local node stays up. */
const OFFLINE_PEERS: NodeHealth[] = NODES.map((node) =>
  node.local === true ? node : { ...node, online: false, error: 'connect ETIMEDOUT' },
);

function manifest(
  id: string,
  title: string,
  description: string,
  scopes: string[],
  minutes: number,
  tags: string[],
  schema?: unknown,
): Manifest {
  return {
    id,
    version: '1.0.0',
    title,
    description,
    provider: { id: id.split('.')[0], kind: 'http' },
    requiredScopes: scopes,
    publishedAt: ago(minutes),
    tags,
    ...(schema === undefined ? {} : { input: { schema } }),
  };
}

const SCHEMA = {
  type: 'object',
  properties: { message: { type: 'string', description: 'Text to echo back' } },
  required: ['message'],
  additionalProperties: false,
};

/** Catalogues keyed by node alias. */
export const CATALOGS: Record<string, CatalogEntry[]> = {
  [LOCAL_ALIAS]: [
    {
      manifest: manifest(
        'local.ping',
        'Node heartbeat',
        'Return the local node identity and current clock. Useful for reachability checks.',
        ['local.read'],
        180,
        ['diagnostics', 'local'],
      ),
    },
    {
      manifest: manifest(
        'local.audit.query',
        'Recent audit trail',
        'Read the last invocation decisions recorded by this node, newest first.',
        ['audit.read'],
        95,
        ['audit', 'read'],
      ),
    },
  ],
  [PEER_ALIAS]: [
    {
      manifest: manifest(
        'echo.echo',
        'Echo',
        'Echo a message back together with the verified caller subject and capability id.',
        ['echo.read'],
        12,
        ['demo', 'text'],
        SCHEMA,
      ),
    },
    {
      manifest: manifest(
        'text.summarize',
        'Summarize document',
        'Produce a short abstract for a pasted document, preserving headings and figures.',
        ['text.read', 'text.write'],
        47,
        ['text', 'llm'],
      ),
    },
    {
      manifest: manifest(
        'kg.search',
        'Knowledge graph search',
        'Query the federated knowledge graph and return matching triples with provenance.',
        ['kg.read'],
        240,
        ['search', 'knowledge'],
      ),
    },
    {
      manifest: manifest(
        'echo.secret',
        'Restricted echo',
        'Echo variant gated behind a grant that this subject does not hold.',
        ['secret.read'],
        300,
        ['demo', 'restricted'],
      ),
    },
  ],
  [OFFLINE_ALIAS]: [],
};

/** Entries rejected by signature/manifest verification, surfaced but hidden. */
export const DROPPED: DroppedEntry[] = [
  {
    id: 'kg.import',
    version: '0.9.0',
    signer: 'dsh:unknown-node',
    reason: 'signature_invalid',
  },
];

/** Mutable session state so enable/disable and revoke really change the UI. */
export interface MockState {
  community?: MockCommunity;
  imPreview?: ReturnType<typeof createImPreview>;
  sourceResponse?: MockSourceResponse;
  clock: () => number;
  tools: ToolEntry[];
  grants: GrantRecord[];
  peers: PeerRecord[];
  audits: AuditRecord[];
  managedNodes: Map<string, ManagedNode[]>;
  managedData: Map<string, Pick<MockState, 'grants' | 'peers' | 'audits'>>;
  secretConfigured: boolean;
  invokes: number;
}

/** Fresh state for one preview mount. */
export function initialState(clock: () => number = Date.now): MockState {
  return {
    clock,
    tools: [
      {
        toolName: 'commons_echo_echo',
        node: PEER_ALIAS,
        capabilityId: 'echo.echo',
        version: '1.0.0',
        title: 'Echo',
      },
    ],
    grants: [
      {
        grantId: 'grant-8f21',
        subject: 'node:local-a',
        capabilityId: 'echo.echo',
        scopes: ['echo.read'],
        issuedAt: ago(1_440),
        expiresAt: ago(-10_080),
      },
      {
        grantId: 'grant-3c07',
        subject: 'node:local-a',
        capabilityId: 'text.summarize',
        scopes: ['text.read'],
        issuedAt: ago(2_880),
        revokedAt: ago(600),
      },
    ],
    peers: [
      {
        nodeId: 'dsh:b7f3…91ac',
        name: 'Research cluster',
        endpoint: 'https://node-b.internal:8443',
        trustLevel: 'pinned',
        createdAt: ago(20_160),
      },
      {
        nodeId: 'dsh:0e42…cc18',
        name: 'Archive (cold)',
        endpoint: 'https://archive.internal:8443',
        trustLevel: 'pinned',
        createdAt: ago(43_200),
      },
    ],
    audits: [
      {
        requestId: 'req-7d19',
        capabilityId: 'echo.echo',
        capabilityVersion: '1.0.0',
        outcome: 'succeeded',
        decision: 'allow',
        durationMs: 42,
        createdAt: ago(3),
      },
      {
        requestId: 'req-2a55',
        capabilityId: 'echo.secret',
        capabilityVersion: '1.0.0',
        outcome: 'denied',
        decision: 'no_grant',
        durationMs: 11,
        createdAt: ago(8),
      },
      {
        requestId: 'req-bb02',
        capabilityId: 'text.summarize',
        capabilityVersion: '1.0.0',
        outcome: 'succeeded',
        decision: 'allow',
        durationMs: 318,
        createdAt: ago(26),
      },
      {
        requestId: 'req-91fe',
        capabilityId: 'kg.search',
        capabilityVersion: '1.0.0',
        outcome: 'timeout',
        decision: 'allow',
        durationMs: 15_000,
        createdAt: ago(74),
      },
    ],
    managedNodes: new Map(),
    managedData: new Map(),
    secretConfigured: true,
    invokes: 0,
  };
}

/** Compose a structural response without needing a DOM `Response`. */
function reply(body: unknown, status = 200): TransportResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body,
  };
}

/** Stable error envelope matching the Host contract. */
function fail(code: string, message: string, status = 400, details?: unknown): TransportResponse {
  return reply(
    { error: details === undefined ? { code, message } : { code, message, details } },
    status,
  );
}

/** The catalog action used by both the list and the manifest drill-in. */
function catalog(body: Record<string, unknown>): TransportResponse {
  const action = body.action;
  if (action === 'local') return reply({ entries: CATALOGS[LOCAL_ALIAS], dropped: [] });
  if (action === 'peer' || action === 'manifest') {
    const alias = field(body, 'node');
    if (!(alias in CATALOGS)) {
      return fail('COMMONS_PLUGIN_UNKNOWN_NODE', `Unknown node alias: ${alias}`, 404);
    }
    if (alias === OFFLINE_ALIAS) {
      return fail('PEER_UNREACHABLE', 'Archive (cold) is offline', 502);
    }
    const nodeCatalog = CATALOGS[alias] ?? [];
    if (action === 'manifest') {
      const found = nodeCatalog.find((entry) => entry.manifest.id === body.capabilityId)?.manifest;
      if (found === undefined) return fail('CAPABILITY_NOT_FOUND', 'No such capability', 404);
      return reply({
        manifest: found,
        toolName: `commons_${String(found.id).replace(/\W/g, '_')}`,
      });
    }
    return reply({ entries: nodeCatalog, dropped: alias === PEER_ALIAS ? DROPPED : [] });
  }
  return fail('BAD_REQUEST', 'Unknown catalog action');
}

/** Install a stateful in-memory Host representing every `api/dsh-commons/*` route. */
export function createMockTransport(
  state: MockState,
  options: MockTransportOptions = {},
): Transport {
  const scenario = options.scenario ?? 'ready';
  const hasCommunity = [
    'ready',
    'mvp',
    'discovery',
    'unconfigured',
    'slow',
    'offline',
    'operator',
    'nonoperator',
  ].includes(scenario);
  const im = hasCommunity
    ? (state.community ??= createMockCommunity(
        scenario !== 'nonoperator' && scenario !== 'discovery',
        state.clock,
        () => state.sourceResponse ?? 'ready',
      ))
    : undefined;
  const identityId =
    options.identityId ??
    (scenario === 'discovery' || scenario === 'unconfigured'
      ? DISCOVERY_USER
      : im?.defaultIdentity);
  const clientId = options.clientId ?? 'default';
  const preview = options.contract === 'v1' ? (state.imPreview ??= createImPreview()) : undefined;
  const delayMs = scenario === 'slow' ? 2_400 : (options.delayMs ?? 90);
  const wait = delayMs > 0 ? () => new Promise((resolve) => setTimeout(resolve, delayMs)) : null;
  return async (path, init) => {
    // `skeleton` never settles: every request stays in flight so the panel's
    // loading geometry can be reviewed without a race against the data.
    if (scenario === 'skeleton') return await new Promise<TransportResponse>(() => {});
    if (wait !== null) await wait();
    if (scenario === 'unconfigured' && ['catalog', 'tools', 'invoke', 'admin'].includes(path)) {
      return fail(
        'COMMONS_PLUGIN_NOT_CONFIGURED',
        'Choose a node key file in Commons settings to enable capability tools.',
        503,
      );
    }
    let body: Record<string, unknown> = {};
    if (typeof init?.body === 'string') {
      try {
        const value: unknown = JSON.parse(init.body);
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
          return fail(
            path === 'im/command' ? 'IM_INVALID_INPUT' : 'BAD_REQUEST',
            'Expected a JSON object.',
          );
        }
        body = value as Record<string, unknown>;
      } catch {
        return fail(
          path === 'im/command' ? 'IM_INVALID_INPUT' : 'BAD_REQUEST',
          'Expected a JSON object.',
        );
      }
    }
    const [route = '', search] = path.split('?', 2);
    const readIm = () => im?.read(identityId ?? '', clientId);
    const statusCommunity = () => {
      const seed = readIm();
      return seed && preview ? preview.status(seed, clientId) : seed;
    };
    switch (route) {
      case 'onboarding':
        if (!preview || init?.method !== 'POST') return fail('NOT_FOUND', 'No preview data', 404);
        return reply(preview.updateGuide(clientId, body as GuideUpdate));
      case 'settings':
        if (init?.method === 'POST')
          return fail(
            'COMMONS_PLUGIN_SETTINGS_UNAVAILABLE',
            'Preview settings are read-only.',
            503,
          );
        return reply({
          revision: 'preview',
          writable: false,
          config: {
            identity: {},
            community: { enabled: hasCommunity, allowPrivateOrigins: [], recommendedSources: [] },
            peers: [],
            ...(scenario === 'unconfigured'
              ? {}
              : { node: { alias: LOCAL_ALIAS, endpoint: NODES[0]?.endpoint } }),
            admin: { enabled: scenario !== 'unconfigured', tokenKey: 'DSH_COMMONS_ADMIN_TOKEN' },
            tools: { autoEnable: [] },
            limits: { timeoutMs: 15000, envelopeTtlSeconds: 60, maxOutputChars: 6000 },
          },
        });
      case 'status': {
        const query = new URLSearchParams(search);
        if (query.has('view')) {
          const seed = readIm();
          if (!preview || !seed) return fail('IM_NOT_FOUND', 'No community page', 404);
          try {
            return reply({ community: { page: preview.page(seed, clientId, query) } });
          } catch (error) {
            if (error instanceof MockImError)
              return fail(error.code, error.message, error.status, error.details);
            throw error;
          }
        }
        if (scenario === 'unconfigured') {
          const community = statusCommunity();
          return reply({
            version: '0.1.0-preview',
            configured: false,
            community,
            onboarding: preview?.guide(clientId, community),
          });
        }
        if (scenario === 'error') {
          return fail(
            'COMMONS_PLUGIN_CONFIG_INVALID',
            'config.node.alias must be a non-empty string',
            500,
            { issues: ['config.node.alias: expected string, received undefined'] },
          );
        }
        const nodes = scenario === 'offline' ? OFFLINE_PEERS : NODES;
        let community: StatusPayload['community'];
        try {
          community = statusCommunity();
        } catch (error) {
          if (error instanceof MockImError)
            return fail(error.code, error.message, error.status, error.details);
          throw error;
        }
        return reply({
          version: '0.1.0-preview',
          configured: true,
          identity: { nodeId: 'dsh:a1c9…77de' },
          subject: 'node:local-a',
          node: nodes[0],
          peers: nodes.slice(1),
          admin: { enabled: true, tokenConfigured: state.secretConfigured },
          tools: { catalog: 'commons_catalog' },
          ...(preview && { onboarding: preview.guide(clientId, community) }),
          ...(community === undefined ? {} : { community }),
        } satisfies StatusPayload);
      }
      case 'im/command': {
        if (im === undefined || identityId === undefined) {
          return fail('IM_FORBIDDEN', 'You do not have permission for this community action.', 403);
        }
        if (init?.method !== 'POST')
          return fail('IM_INVALID_INPUT', 'Use POST to submit a community action.');
        try {
          const seed = preview && im.read(identityId, clientId);
          const local = seed && preview.command(seed, clientId, body);
          return reply(
            local ??
              im.execute(
                identityId,
                clientId,
                body,
                seed && preview.attachments(seed, clientId, body),
              ),
          );
        } catch (error) {
          if (error instanceof MockImError)
            return fail(error.code, error.message, error.status, error.details);
          throw error;
        }
      }
      case 'im/media': {
        const seed = readIm();
        if (!preview || !seed || !['POST', 'PUT'].includes(init?.method ?? ''))
          return fail('IM_NOT_FOUND', 'No preview media', 404);
        try {
          return reply(
            preview.upload(seed, clientId, new URLSearchParams(search), body, init?.blob),
          );
        } catch (error) {
          if (error instanceof MockImError)
            return fail(error.code, error.message, error.status, error.details);
          throw error;
        }
      }
      case 'catalog': {
        if (scenario === 'empty') return reply({ entries: [], dropped: [] });
        if (scenario === 'offline') {
          // `local` carries no node field; everything else names its target.
          const alias = body.action === 'local' ? LOCAL_ALIAS : field(body, 'node');
          const target = NODES.find((node) => node.alias === alias);
          if (target?.local !== true) {
            return fail('PEER_UNREACHABLE', `${alias} is offline`, 502);
          }
        }
        return catalog(body);
      }
      case 'tools': {
        const action = body.action;
        if (action === 'list') {
          return reply({
            tools: scenario === 'empty' ? [] : state.tools,
            catalogTool: 'commons_catalog',
          });
        }
        if (action === 'enable') {
          const node = field(body, 'node');
          const capabilityId = field(body, 'capabilityId');
          const version = field(body, 'version');
          const entry = CATALOGS[node]?.find(
            ({ manifest }) => manifest.id === capabilityId && manifest.version === version,
          );
          const tool: ToolEntry = {
            toolName: `commons_${capabilityId.replace(/\W/g, '_')}`,
            node,
            capabilityId,
            version,
            title: entry?.manifest.title ?? capabilityId,
          };
          if (!state.tools.some((item) => item.toolName === tool.toolName)) {
            state.tools = [...state.tools, tool];
          }
          return reply({ tool });
        }
        if (action === 'disable') {
          const name = field(body, 'toolName');
          const existed = state.tools.some((item) => item.toolName === name);
          state.tools = state.tools.filter((item) => item.toolName !== name);
          return existed
            ? reply({ removed: true, toolName: name })
            : fail('COMMONS_PLUGIN_TOOL_UNKNOWN', 'Unknown tool', 404);
        }
        return fail('BAD_REQUEST', 'Unknown tools action');
      }
      case 'invoke': {
        state.invokes += 1;
        const capabilityId = field(body, 'capabilityId');
        if (scenario === 'offline') {
          return reply({
            result: {
              ok: false,
              status: 502,
              attempts: 2,
              retryable: true,
              error: { code: 'PEER_UNREACHABLE', message: 'The peer did not answer in time' },
            },
          });
        }
        state.audits = [
          {
            requestId: `req-preview-${state.invokes}`,
            capabilityId,
            capabilityVersion: field(body, 'version', '1.0.0'),
            outcome: capabilityId === 'echo.secret' ? 'denied' : 'succeeded',
            decision: capabilityId === 'echo.secret' ? 'no_grant' : 'allow',
            durationMs: 42,
            createdAt: new Date().toISOString(),
          },
          ...state.audits,
        ];
        if (capabilityId === 'echo.secret') {
          return reply({
            result: {
              ok: false,
              status: 403,
              attempts: 1,
              retryable: false,
              error: { code: 'NO_GRANT', message: 'No active grant for this subject and scope' },
            },
          });
        }
        return reply({
          result: {
            ok: true,
            attempts: 1,
            response: {
              status: 200,
              requestId: `req-preview-${state.invokes}`,
              durationMs: 42,
              output: {
                echo: body.input ?? {},
                subject: 'node:local-a',
                capability: `${capabilityId}@${field(body, 'version', '1.0.0')}`,
              },
            },
          },
        });
      }
      case 'secrets': {
        if (init?.method === 'POST') {
          if (body.clear === true) state.secretConfigured = false;
          else if (typeof body.value === 'string') state.secretConfigured = true;
          else return fail('BAD_REQUEST', 'Provide value or clear');
        }
        return reply({
          configured: state.secretConfigured,
          key: 'DSH_COMMONS_ADMIN_TOKEN',
          source: 'credential',
          writable: true,
        });
      }
      case 'admin/nodes': {
        if (scenario === 'unconfigured')
          return fail('NOT_FOUND', 'Administration is disabled.', 404);
        const nodes = state.managedNodes.get(clientId) ?? [];
        if (init?.method !== 'POST') return reply({ nodes, writable: true });
        const previous = nodes.find((node) => node.id === body.id);
        if (body.id && (!previous || previous.revision !== body.revision)) {
          return fail(
            'COMMONS_PLUGIN_SETTINGS_CONFLICT',
            'Reload the node list and try again.',
            409,
          );
        }
        const endpoint = field(body, 'endpoint').replace(/\/+$/, '');
        const auth = body.auth === 'iam' ? 'iam' : 'token';
        if (
          (!previous || previous.endpoint !== endpoint || previous.auth !== auth) &&
          !body.token
        ) {
          return fail('BAD_REQUEST', 'Enter the credential for this node.');
        }
        if (nodes.some((node) => node.id !== previous?.id && node.endpoint === endpoint)) {
          return fail('BAD_REQUEST', 'This address is already in the list. Edit the saved node.');
        }
        const node: ManagedNode = {
          id: previous?.id ?? crypto.randomUUID(),
          revision: crypto.randomUUID(),
          name: field(body, 'name'),
          endpoint,
          auth,
        };
        state.managedNodes.set(
          clientId,
          previous ? nodes.map((entry) => (entry.id === node.id ? node : entry)) : [...nodes, node],
        );
        if (!state.managedData.has(endpoint))
          state.managedData.set(endpoint, { grants: [], peers: [], audits: [] });
        return reply(node);
      }
      case 'admin': {
        let data: Pick<MockState, 'grants' | 'peers' | 'audits'> = state;
        const target = body.target as
          | Pick<ManagedNode, 'id' | 'revision'>
          | { localEndpoint: string }
          | undefined;
        if (target && 'localEndpoint' in target && target.localEndpoint !== NODES[0]?.endpoint) {
          return fail('COMMONS_PLUGIN_SETTINGS_CONFLICT', 'Select the local node again.', 409);
        }
        if (target && 'id' in target) {
          const node = state.managedNodes.get(clientId)?.find((entry) => entry.id === target.id);
          if (!node || node.revision !== target.revision)
            return fail('COMMONS_PLUGIN_SETTINGS_CONFLICT', 'Select the node again.', 409);
          const saved = state.managedData.get(node.endpoint);
          if (!saved) return fail('COMMONS_PLUGIN_UNKNOWN_NODE', 'Select a saved node.', 404);
          data = saved;
        }
        const action = field(body, 'action');
        if (action === 'grants.list') return reply({ grants: data.grants } satisfies AdminPayload);
        if (action === 'peers.list') return reply({ peers: data.peers } satisfies AdminPayload);
        if (action === 'audit.list') {
          return reply({ invocations: data.audits } satisfies AdminPayload);
        }
        if (action === 'grants.create') {
          const grant: GrantRecord = {
            grantId: `grant-preview-${data.grants.length + 1}`,
            subject: field(body, 'subject'),
            capabilityId: field(body, 'capabilityId'),
            scopes: Array.isArray(body.scopes) ? body.scopes.map(String) : [],
            issuedAt: new Date().toISOString(),
          };
          data.grants = [grant, ...data.grants];
          return reply({ grant } satisfies AdminPayload);
        }
        if (action === 'grants.revoke') {
          const id = field(body, 'grantId');
          const grant = data.grants.find((item) => item.grantId === id);
          if (grant === undefined) return fail('GRANT_NOT_FOUND', 'Unknown grant', 404);
          data.grants = data.grants.map((item) =>
            item.grantId === id ? { ...item, revokedAt: new Date().toISOString() } : item,
          );
          return reply({ grant: data.grants.find((item) => item.grantId === id) });
        }
        return fail('BAD_REQUEST', `Unknown admin action: ${action}`);
      }
      default:
        return fail('NOT_FOUND', `No mock route for ${path}`, 404);
    }
  };
}
