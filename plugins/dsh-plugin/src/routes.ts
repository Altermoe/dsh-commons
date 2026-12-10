/**
 * Host-side HTTP surface of the DSH Commons panel.
 *
 * The browser half never talks to a Commons node: it calls these exact Fetch
 * routes on the shared `/api` bridge, which is owner-only. Everything below
 * only validates the wire body, dispatches to the plugin host, and renders the
 * uniform `{ error: { code, message, details? } }` envelope. Secret values,
 * private keys and node tokens never cross this boundary.
 */
import { errorResponse, normalizePluginError } from '@dsh-commons/dsh-adapter';
import type { ConnectionLike, PluginContextLike } from '@dsh-commons/dsh-adapter';
import {
  nodeRootSetupCodeSchema,
  nodeSettingsPayloadSchema,
  type NodeServerFeature,
  type NodeSettingsResponse,
} from '@dsh-commons/protocol';
import {
  communityAdminGrantSchema,
  communityAdminSearchSchema,
  communityIdSchema,
  type CommunityAdminMember,
  type CommunityAdminMembers,
  type CommunityAdminSpaces,
} from '@dsh-commons/protocol/community';
import { z, ZodError } from 'zod';
import type { CommunityBridge } from './community/bridge.js';
import type { CommonsControl } from './control.js';
import {
  managedNodeWriteSchema,
  type ManagedNodeWrite,
  type ManagedNodes,
} from './managed-nodes.js';
import type { OnboardingStorage } from './onboarding-storage.js';
import type { PluginSettings } from './settings.js';

/** One route level below the shared `/api` bridge. */
export const ROUTES_PREFIX = '/api/dsh-commons';

export const STATUS_PATH = `${ROUTES_PREFIX}/status`;
export const CATALOG_PATH = `${ROUTES_PREFIX}/catalog`;
export const TOOLS_PATH = `${ROUTES_PREFIX}/tools`;
export const INVOKE_PATH = `${ROUTES_PREFIX}/invoke`;
export const ADMIN_PATH = `${ROUTES_PREFIX}/admin`;
export const SECRETS_PATH = `${ROUTES_PREFIX}/secrets`;
export const SETTINGS_PATH = `${ROUTES_PREFIX}/settings`;
export const ONBOARDING_PATH = `${ROUTES_PREFIX}/onboarding`;
export const CONTROL_PATH = `${ROUTES_PREFIX}/control`;

/** Structured logger handed in by `index.ts`. */
export type RouteLogger = (level: 'info' | 'warn' | 'error', message: string) => void;

/**
 * Operations the HTTP layer needs from the plugin host. Keeping this narrow is
 * what lets `routes.ts` stay free of tool/gateway/credential state.
 */
export interface RouteHost {
  /** Package version reported by `GET /status`. */
  readonly version: string;
  readonly community?: CommunityBridge;
  readonly control: CommonsControl;
  readonly settings: PluginSettings;
  readonly managedNodes: ManagedNodes;
  saveManagedNode(input: ManagedNodeWrite): Promise<unknown>;
  replaceNodeCredential(input: NodeCredentialRequest): Promise<{ target: ManagedNodeTarget }>;
  rootAdmin(input: RootAdminRequest): Promise<unknown>;
  managedNodeStatuses(input: ManagedNodeStatusRequest): Promise<{ nodes: ManagedNodeStatus[] }>;
  nodeSettings(input: NodeSettingsRequest): Promise<NodeSettingsResponse>;
  nodeCommunityOperators(
    input: NodeCommunityOperatorRequest,
  ): Promise<CommunityAdminMember | CommunityAdminMembers | CommunityAdminSpaces>;
  readonly onboarding: OnboardingStorage;
  onboardingEligible(): Promise<boolean>;
  diagnostics(): object;
  /** Whether the admin route should be registered at all. */
  adminEnabled(): boolean;
  status(cachedHealth?: boolean): Promise<unknown>;
  catalog(input: CatalogRequest): Promise<unknown>;
  tools(input: ToolsRequest): Promise<unknown>;
  invoke(input: InvokeRequest): Promise<unknown>;
  admin(input: AdminRequest): Promise<unknown>;
  secretsStatus(): Promise<unknown>;
  writeSecret(input: SecretsWriteRequest): Promise<unknown>;
}

const aliasSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9-]{0,15}$/,
    'must be 1-16 lowercase letters, digits or dashes, starting with a letter',
  );
const capabilityIdSchema = z
  .string()
  .min(3)
  .max(128)
  .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/, 'must be a lowercase capability id');
const capabilityVersionSchema = z
  .string()
  .max(48)
  .regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,32})?$/, 'must be a semantic version');
const sessionIdSchema = z.string().min(1).max(200);
const toolNameSchema = z.string().min(1).max(128);
const limitSchema = z.number().int().min(1).max(200).optional();
const subjectSchema = z
  .string()
  .min(3)
  .max(160)
  .regex(/^(?:node|user):[A-Za-z0-9:._@-]+$/, 'must be node:<id> or user:<id>');
const scopeSchema = z
  .string()
  .min(3)
  .max(64)
  .regex(/^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/, 'must be a lowercase scope');
const grantIdSchema = z.uuid();
const nodeIdSchema = z.string().regex(/^dsh:[A-Za-z0-9_-]{43}$/, 'must be a dsh node id');
const endpointSchema = z.url({ protocol: /^https?$/ });
const publicKeyJwkSchema = z
  .object({
    kty: z.literal('OKP'),
    crv: z.literal('Ed25519'),
    x: z.string().min(1),
    kid: z.string().min(1).max(64).optional(),
  })
  .strict();
const trustLevelSchema = z.enum(['catalog', 'invoke']);

/** Manifest envelope accepted by `catalog.publish`; the node validates deeper. */
const manifestSchema = z
  .object({
    schemaVersion: z.literal('dsh.manifest/1'),
    id: capabilityIdSchema,
    version: capabilityVersionSchema,
    title: z.string().min(1).max(120),
    description: z.string().max(2000),
    provider: z.object({
      id: z.string().min(1).max(64),
      kind: z.enum(['local', 'agent', 'tool', 'remote']),
    }),
    requiredScopes: z.array(scopeSchema).max(16),
    input: z.object({
      mediaType: z.literal('application/json'),
      schema: z.unknown().optional(),
    }),
    output: z.object({
      mediaType: z.literal('application/json'),
      schema: z.unknown().optional(),
    }),
    compatibility: z
      .object({
        minProtocol: z.string().min(1).max(64),
        maxProtocol: z.string().min(1).max(64).optional(),
      })
      .passthrough()
      .optional(),
    tags: z.array(z.string().min(1).max(32)).max(16),
    publishedAt: z.iso.datetime(),
  })
  .passthrough();

export const catalogBodySchema = z.discriminatedUnion('action', [
  // `node` is accepted but ignored for the local action so the panel may send
  // its currently selected node uniformly.
  z.object({ action: z.literal('local'), node: aliasSchema.optional() }).strict(),
  z.object({ action: z.literal('peer'), node: aliasSchema }).strict(),
  z
    .object({
      action: z.literal('manifest'),
      node: aliasSchema,
      capabilityId: capabilityIdSchema,
      version: capabilityVersionSchema,
    })
    .strict(),
]);
export type CatalogRequest = z.output<typeof catalogBodySchema>;

export const toolsBodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list'), sessionId: sessionIdSchema }).strict(),
  z
    .object({
      action: z.literal('enable'),
      sessionId: sessionIdSchema,
      node: aliasSchema,
      capabilityId: capabilityIdSchema,
      version: capabilityVersionSchema,
    })
    .strict(),
  z
    .object({
      action: z.literal('disable'),
      sessionId: sessionIdSchema,
      toolName: toolNameSchema,
    })
    .strict(),
]);
export type ToolsRequest = z.output<typeof toolsBodySchema>;

export const invokeBodySchema = z
  .object({
    node: aliasSchema,
    capabilityId: capabilityIdSchema,
    version: capabilityVersionSchema,
    input: z.json(),
    idempotencyKey: z.string().min(1).max(128).optional(),
  })
  .strict();
export type InvokeRequest = z.output<typeof invokeBodySchema>;

const adminTargetSchema = z.union([
  z.strictObject({ id: z.uuid(), revision: z.uuid() }),
  z.strictObject({ localEndpoint: endpointSchema }),
]);
export type ManagedNodeTarget = z.output<typeof adminTargetSchema>;
const nodeCredentialSchema = z.strictObject({
  target: adminTargetSchema,
  token: z.string().trim().min(1).max(4096),
  auth: z.enum(['token', 'iam']).optional(),
});
export type NodeCredentialRequest = z.output<typeof nodeCredentialSchema>;
const nodeStatusesSchema = z.strictObject({
  targets: z.array(adminTargetSchema).min(1).max(32),
  checkFeatures: z.boolean().optional(),
});
export type ManagedNodeStatusRequest = z.output<typeof nodeStatusesSchema>;
export type NodeFeatureSupport = 'supported' | 'unsupported' | 'unknown';
export type NodeFeatureStatuses = Partial<Record<NodeServerFeature, NodeFeatureSupport>>;
export interface ManagedNodeStatus {
  target: ManagedNodeTarget;
  name?: string;
  administrator?: boolean;
  credentialRejected?: boolean;
  serverVersion?: string;
  features?: NodeFeatureStatuses;
}
const nodeSettingsBodySchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('read'), target: adminTargetSchema }),
  nodeSettingsPayloadSchema
    .extend({ action: z.literal('write'), target: adminTargetSchema })
    .strict(),
]);
export type NodeSettingsRequest = z.output<typeof nodeSettingsBodySchema>;
const nodeCommunityOperatorSchema = z.discriminatedUnion('action', [
  communityAdminSearchSchema.extend({ action: z.literal('spaces'), target: adminTargetSchema }),
  communityAdminSearchSchema.extend({
    action: z.literal('members'),
    target: adminTargetSchema,
    communityId: communityIdSchema,
  }),
  communityAdminGrantSchema.extend({
    action: z.literal('grant'),
    target: adminTargetSchema,
    communityId: communityIdSchema,
  }),
]);
export type NodeCommunityOperatorRequest = z.output<typeof nodeCommunityOperatorSchema>;

// Older clients omit target. New clients identify the connection shown in the form.
const adminCommand = z.strictObject({ target: adminTargetSchema.optional() });

export const rootAdminBodySchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('status'), target: adminTargetSchema }),
  z.strictObject({
    action: z.literal('claim'),
    target: adminTargetSchema,
    setupCode: z.string().trim().pipe(nodeRootSetupCodeSchema),
  }),
]);
export type RootAdminRequest = z.output<typeof rootAdminBodySchema>;

export const adminBodySchema = z.discriminatedUnion('action', [
  adminCommand.extend({ action: z.literal('grants.list'), limit: limitSchema }),
  adminCommand.extend({
    action: z.literal('grants.create'),
    subject: subjectSchema,
    capabilityId: capabilityIdSchema,
    scopes: z.array(scopeSchema).min(1).max(32),
    expiresAt: z.iso.datetime().optional(),
  }),
  adminCommand.extend({ action: z.literal('grants.revoke'), grantId: grantIdSchema }),
  adminCommand.extend({ action: z.literal('peers.list'), includeRevoked: z.boolean().optional() }),
  adminCommand.extend({
    action: z.literal('peers.upsert'),
    nodeId: nodeIdSchema,
    name: z.string().min(1).max(120),
    endpoint: endpointSchema,
    publicKeyJwk: publicKeyJwkSchema,
    trustLevel: trustLevelSchema,
  }),
  adminCommand.extend({ action: z.literal('peers.revoke'), nodeId: nodeIdSchema }),
  adminCommand.extend({ action: z.literal('audit.list'), limit: limitSchema }),
  adminCommand.extend({ action: z.literal('catalog.publish'), manifest: manifestSchema }),
  adminCommand.extend({
    action: z.literal('catalog.retire'),
    capabilityId: capabilityIdSchema,
    version: capabilityVersionSchema,
  }),
  adminCommand.extend({
    action: z.literal('im.publish'),
    channelId: z.string().min(1).max(255),
    peerNodeId: nodeIdSchema,
  }),
]);
export type AdminRequest = z.output<typeof adminBodySchema>;

export const secretsWriteBodySchema = z
  .object({
    /** Optional guard: when present it must name the configured token key. */
    key: z.string().min(1).max(128).optional(),
    value: z.string().min(1).max(4096).optional(),
    clear: z.boolean().optional(),
  })
  .strict()
  .refine((body) => (body.value !== undefined) !== (body.clear === true), {
    message: 'exactly one of value or clear is required',
  });
export type SecretsWriteRequest = z.output<typeof secretsWriteBodySchema>;

interface RouteSpec {
  readonly path: string;
  readonly methods: readonly ('GET' | 'POST' | 'PUT')[];
  fetch(request: Request): Promise<Response>;
}

/** Build the JSON response used by every successful route. */
export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

/** Map a thrown value onto the shared error envelope. */
function respondError(error: unknown): Response {
  if (error instanceof ZodError) {
    const issues = error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    }));
    return jsonResponse(400, {
      error: {
        code: 'BAD_REQUEST',
        message: 'request failed schema validation',
        details: { issues },
      },
    });
  }
  return errorResponse(error);
}

/** Read a JSON body without leaking parser internals. */
async function readJson(request: Request): Promise<unknown> {
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw protocolBadRequest('request body could not be read');
  }
  if (text.trim().length === 0) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw protocolBadRequest('request body is not valid JSON');
  }
}

/** A protocol `BAD_REQUEST` failure without importing the protocol package. */
function protocolBadRequest(message: string): Error {
  return Object.assign(new Error(message), { code: 'BAD_REQUEST' });
}

/** Wrap one handler so every failure becomes the shared JSON envelope. */
function guard(
  handler: (request: Request) => Promise<Response>,
): (request: Request) => Promise<Response> {
  return async (request) => {
    try {
      return await handler(request);
    } catch (error) {
      return respondError(error);
    }
  };
}

function routeSpecs(host: RouteHost): RouteSpec[] {
  const community = host.community;
  const specs: RouteSpec[] = [
    {
      path: CONTROL_PATH,
      methods: ['GET', 'POST'],
      fetch: guard(async (request) => {
        if (request.method === 'GET') return jsonResponse(200, host.control.list());
        return jsonResponse(
          200,
          await host.control.dispatchUi(await readJson(request), 'panel', request.signal),
        );
      }),
    },
    {
      path: `${CONTROL_PATH}/decision`,
      methods: ['POST'],
      fetch: guard(async (request) =>
        jsonResponse(200, await host.control.decide(await readJson(request), request.signal)),
      ),
    },
    {
      path: SETTINGS_PATH,
      methods: ['GET', 'POST'],
      fetch: guard(async (request) =>
        jsonResponse(
          200,
          request.method === 'GET'
            ? { ...host.settings.read(), ...host.diagnostics() }
            : await host.settings.write(await readJson(request)),
        ),
      ),
    },
    {
      path: ONBOARDING_PATH,
      methods: ['POST'],
      fetch: guard(async (request) =>
        jsonResponse(200, await host.onboarding.update(await readJson(request))),
      ),
    },
    {
      path: STATUS_PATH,
      methods: ['GET'],
      fetch: guard(async (request) => {
        const query = new URL(request.url).searchParams;
        const cachedHealth = query.get('health') === 'cached';
        if (query.get('imVersion') !== '1')
          return jsonResponse(200, await host.status(cachedHealth));
        if (community && query.has('view'))
          return jsonResponse(200, { community: { page: await community.page(query) } });
        const [status, im, progress] = await Promise.all([
          host.status(cachedHealth),
          community?.snapshot(query).catch((error: unknown) => {
            return { communityError: normalizePluginError(error).body.error };
          }),
          host.onboarding.read(),
        ]);
        const eligible =
          im !== undefined && 'used' in im && !im.used && (await host.onboardingEligible());
        return jsonResponse(
          200,
          Object.assign(
            {},
            status,
            im && ('communityError' in im ? im : { community: im.community }),
            { onboarding: { ...progress, eligible } },
          ),
        );
      }),
    },
    {
      path: CATALOG_PATH,
      methods: ['POST'],
      fetch: guard(async (request) =>
        jsonResponse(200, await host.catalog(catalogBodySchema.parse(await readJson(request)))),
      ),
    },
    {
      path: TOOLS_PATH,
      methods: ['POST'],
      fetch: guard(async (request) =>
        jsonResponse(200, await host.tools(toolsBodySchema.parse(await readJson(request)))),
      ),
    },
    {
      path: INVOKE_PATH,
      methods: ['POST'],
      fetch: guard(async (request) =>
        jsonResponse(200, await host.invoke(invokeBodySchema.parse(await readJson(request)))),
      ),
    },
    {
      path: SECRETS_PATH,
      methods: ['GET', 'POST'],
      fetch: guard(async (request) => {
        if (request.method === 'GET') return jsonResponse(200, await host.secretsStatus());
        const body = secretsWriteBodySchema.parse(await readJson(request));
        return jsonResponse(200, await host.writeSecret(body));
      }),
    },
  ];

  if (community) {
    specs.push(
      {
        path: `${ROUTES_PREFIX}/im/command`,
        methods: ['POST'],
        fetch: guard(async (request) => {
          const result = await community.command(
            await readJson(request),
            request.headers.get('idempotency-key'),
          );
          return jsonResponse('state' in result ? 202 : 200, result);
        }),
      },
      {
        path: `${ROUTES_PREFIX}/im/operation`,
        methods: ['POST'],
        fetch: guard(async (request) => {
          const result = await community.operation(await readJson(request));
          return jsonResponse('state' in result ? 202 : 200, result);
        }),
      },
      {
        path: `${ROUTES_PREFIX}/im/media`,
        methods: ['GET', 'POST', 'PUT'],
        fetch: guard((request) => community.media(request, new URL(request.url))),
      },
      {
        path: `${ROUTES_PREFIX}/im/avatar`,
        methods: ['GET'],
        fetch: guard((request) => community.avatar(new URL(request.url).searchParams.get('user'))),
      },
      {
        path: `${ROUTES_PREFIX}/im/governance`,
        methods: ['GET', 'POST', 'PUT'],
        fetch: guard((request) => community.governance(request)),
      },
    );
  }

  specs.push(
    {
      path: `${ADMIN_PATH}/nodes`,
      methods: ['GET', 'POST'],
      fetch: guard(async (request) =>
        jsonResponse(
          200,
          request.method === 'GET'
            ? await host.managedNodes.list()
            : await host.saveManagedNode(managedNodeWriteSchema.parse(await readJson(request))),
        ),
      ),
    },
    {
      path: `${ADMIN_PATH}/root`,
      methods: ['POST'],
      fetch: guard(async (request) => {
        const parsed = rootAdminBodySchema.safeParse(await readJson(request));
        if (!parsed.success)
          throw protocolBadRequest(
            'The request is incomplete. Select the node again and paste the full setup code from its server logs to claim root access.',
          );
        return jsonResponse(200, await host.rootAdmin(parsed.data));
      }),
    },
    {
      path: `${ADMIN_PATH}/nodes/status`,
      methods: ['POST'],
      fetch: guard(async (request) => {
        const parsed = nodeStatusesSchema.safeParse(await readJson(request).catch(() => undefined));
        if (!parsed.success)
          throw protocolBadRequest(
            'Could not read the selected nodes. Return to the node list and try again.',
          );
        return jsonResponse(200, await host.managedNodeStatuses(parsed.data));
      }),
    },
    {
      path: `${ADMIN_PATH}/nodes/credential`,
      methods: ['POST'],
      fetch: guard(async (request) => {
        const parsed = nodeCredentialSchema.safeParse(
          await readJson(request).catch(() => undefined),
        );
        if (!parsed.success)
          throw protocolBadRequest(
            'Could not read the replacement credential. Return to the node list, select the node and enter a credential up to 4096 characters.',
          );
        return jsonResponse(200, await host.replaceNodeCredential(parsed.data));
      }),
    },
    {
      path: `${ADMIN_PATH}/settings`,
      methods: ['POST'],
      fetch: guard(async (request) => {
        const parsed = nodeSettingsBodySchema.safeParse(
          await readJson(request).catch(() => undefined),
        );
        if (!parsed.success)
          throw protocolBadRequest(
            'Could not read the node settings request. Select the node again and check the name and numeric limits.',
          );
        return jsonResponse(200, await host.nodeSettings(parsed.data));
      }),
    },
    {
      path: `${ADMIN_PATH}/community-operators`,
      methods: ['POST'],
      fetch: guard(async (request) => {
        const parsed = nodeCommunityOperatorSchema.safeParse(
          await readJson(request).catch(() => undefined),
        );
        if (!parsed.success)
          throw protocolBadRequest(
            'Could not read the community operator request. Select the node and community again, then check the search or select a current member.',
          );
        return jsonResponse(200, await host.nodeCommunityOperators(parsed.data));
      }),
    },
  );

  // Existing administrative operations still require a profile operator to opt in.
  if (host.adminEnabled()) {
    specs.push({
      path: ADMIN_PATH,
      methods: ['POST'],
      fetch: guard(async (request) =>
        jsonResponse(200, await host.admin(adminBodySchema.parse(await readJson(request)))),
      ),
    });
  }
  return specs;
}

/**
 * Install the panel routes on the shared `/api` bridge.
 *
 * Route registration follows the `connection` service: the panel is optional
 * (a non-Web profile has no bridge) while the tools keep working. Each route
 * is owned by the injection scope, so unloading the plugin removes it.
 */
export function registerCommonsRoutes(
  ctx: PluginContextLike,
  host: RouteHost,
  log: RouteLogger,
): void {
  if (ctx.get('connection') === undefined) {
    log(
      'warn',
      'dsh-commons: COMMONS_PLUGIN_PANEL_UNAVAILABLE - DSH exposes no connection service, so the Commons panel routes are not registered; agent tools keep working',
    );
  }

  ctx.inject(['connection'], (scope) => {
    const connection = scope.get('connection') as ConnectionLike | undefined;
    if (connection === undefined) {
      log(
        'warn',
        'dsh-commons: COMMONS_PLUGIN_PANEL_UNAVAILABLE - the connection service disappeared before route registration',
      );
      return;
    }
    const specs = routeSpecs(host);
    for (const spec of specs) {
      // The bridge returns an async disposer; upstream DSH awaits it on unload.
      scope.effect(
        () =>
          connection.fetch.register({
            path: spec.path,
            methods: spec.methods,
            requestBody: 'buffered',
            fetch: (request) => spec.fetch(request),
          }),
        `dsh-commons: ${spec.path}`,
      );
    }
  });
}
