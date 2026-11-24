/**
 * Host half of the DSH Commons bundle.
 *
 * The plugin exposes exactly one always-on read-only tool (`commons_catalog`).
 * Capability tools are registered on a live agent's own tool registry only
 * after an explicit panel request, and are released on disable, agent disposal
 * and plugin unload. A right-side panel talks to the plugin through exact
 * `/api` Fetch routes; this module owns configuration, identity, the outbound
 * gateway and the session-scoped enablement state.
 */
import { readFileSync } from 'node:fs';
import {
  CATALOG_TOOL_NAME,
  capabilityToolName,
  CommonsGateway,
  CommonsPluginError,
  createCapabilityTool,
  createCatalogTool,
  EnablementStore,
  loadIdentity,
  parseCommunityPluginConfig,
  parseCapabilityRef,
  parseDshCommonsConfig,
  redactedConfigSummary,
} from '@dsh-commons/dsh-adapter';
import { CommunityBridge } from './community/bridge.js';
import type {
  AdminGateway,
  CatalogSource,
  ConfigSummary,
  CredentialStoreLike,
  DshCommonsConfig,
  EnabledToolRef,
  GatewayNode,
  GatewayNodeStatus,
  NodeIdentity,
  PluginContextLike,
  ToolDefinitionLike,
} from '@dsh-commons/dsh-adapter';
import {
  registerCommonsRoutes,
  type AdminRequest,
  type CatalogRequest,
  type InvokeRequest,
  type RouteHost,
  type RouteLogger,
  type SecretsWriteRequest,
  type ToolsRequest,
} from './routes.js';

/** DSH plugin name declared by the Loader row. */
export const name = 'dsh-commons';

/** Host services that must exist before `apply` runs. */
export const inject = ['tools', 'agents'];

const FALLBACK_VERSION = '0.0.0';

/** Package version reported by the panel; read defensively from the bundle. */
function readPackageVersion(): string {
  try {
    const raw = readFileSync(new URL('../package.json', import.meta.url), 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.length > 0
      ? parsed.version
      : FALLBACK_VERSION;
  } catch {
    return FALLBACK_VERSION;
  }
}

const PLUGIN_VERSION = readPackageVersion();

type GatewayInvokeInput = Parameters<CommonsGateway['invoke']>[0];
type InvokeInputValue = GatewayInvokeInput['input'];
type InvokeResultLike = Awaited<ReturnType<CommonsGateway['invoke']>>;
type UpsertPeerInput = Parameters<AdminGateway['upsertPeer']>[0];
type PublishManifest = Parameters<AdminGateway['publish']>[0];

interface RuntimeState {
  readonly config: DshCommonsConfig;
  readonly identity: NodeIdentity;
  readonly summary: ConfigSummary;
  readonly enablement: EnablementStore;
  gateway: CommonsGateway;
  adminToken: string | undefined;
}

interface EnableCapabilityInput {
  readonly node: string;
  readonly capabilityId: string;
  readonly version: string;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Wrap a gateway value in the route envelope unless it is one already. */
function ensureEnvelope(key: string, value: unknown): unknown {
  if (isRecord(value) && key in value) return value;
  return { [key]: value };
}

function startupErrorBody(error: CommonsPluginError): Record<string, unknown> {
  return {
    code: error.code,
    message: error.message,
    ...(error.details === undefined ? {} : { details: error.details }),
  };
}

function unknownNodeError(alias: string): CommonsPluginError {
  return new CommonsPluginError(
    'COMMONS_PLUGIN_UNKNOWN_NODE',
    `node alias "${alias}" is not configured`,
    { node: alias },
  );
}

function toolView(ref: EnabledToolRef): Record<string, unknown> {
  return {
    toolName: ref.toolName,
    node: ref.nodeAlias,
    nodeId: ref.nodeId,
    capabilityId: ref.capabilityId,
    version: ref.version,
    title: ref.title,
  };
}

function nodeView(node: GatewayNode): Record<string, unknown> {
  return {
    alias: node.alias,
    kind: node.kind,
    endpoint: node.endpoint,
    nodeId: node.nodeId,
  };
}

/**
 * Stateful plugin host. It is created per `apply` call, so two DSH profiles in
 * one process never share enablement or configuration.
 */
class CommonsPluginHost implements RouteHost {
  readonly version = PLUGIN_VERSION;
  community?: CommunityBridge;

  private runtime: RuntimeState | undefined;
  private startupError: CommonsPluginError | undefined;
  private readonly sessionTools = new Map<string, Map<string, () => void>>();

  constructor(
    private readonly ctx: PluginContextLike,
    private readonly log: RouteLogger,
  ) {}

  /** Parse configuration and identity; failures leave a documented startup state. */
  async start(rawConfig: unknown): Promise<void> {
    try {
      const community = parseCommunityPluginConfig(rawConfig);
      if (community.enabled) {
        this.community = new CommunityBridge(community, this.ctx.get('profileContext'), () =>
          this.credentials(),
        );
      }
      const config = parseDshCommonsConfig(rawConfig);
      const identity = await loadIdentity(config);
      const adminToken = await this.resolveAdminToken(config);
      this.runtime = {
        config,
        identity,
        summary: redactedConfigSummary(config, identity),
        enablement: new EnablementStore(),
        gateway: this.buildGateway(config, identity, adminToken),
        adminToken,
      };
      this.log(
        'info',
        `dsh-commons: configured identity ${identity.nodeId} with ${config.peers.length} peer(s)`,
      );
    } catch (error) {
      const failure =
        error instanceof CommonsPluginError
          ? error
          : new CommonsPluginError(
              'COMMONS_PLUGIN_CONFIG_INVALID',
              `DSH Commons plugin failed to start: ${messageOf(error)}`,
            );
      this.startupError = failure;
      this.log(
        this.community ? 'info' : 'error',
        `dsh-commons: capabilities unavailable: ${failure.code}: ${failure.message}`,
      );
    }
  }

  /** Register the default tool and lifecycle listeners. Safe in unconfigured mode. */
  install(): void {
    const runtime = this.runtime;
    if (runtime !== undefined) {
      this.ctx.effect(
        () =>
          this.ctx.tools.register(
            createCatalogTool(this.catalogSource(), {
              maxChars: runtime.config.limits.maxOutputChars,
            }),
          ),
        'dsh-commons: commons_catalog tool',
      );
      this.ctx.effect(
        () =>
          this.ctx.on('agent/created', ({ agent }) => {
            this.onAgentCreated(agent.id);
          }),
        'dsh-commons: agent/created listener',
      );
      this.ctx.effect(
        () =>
          this.ctx.on('agent/disposed', ({ agent }) => {
            this.releaseSession(agent.id);
          }),
        'dsh-commons: agent/disposed listener',
      );
    }
    this.ctx.effect(
      () => () => {
        this.releaseAll();
      },
      'dsh-commons: release session tools',
    );
  }

  adminEnabled(): boolean {
    return this.runtime?.config.admin.enabled === true;
  }

  async status(): Promise<unknown> {
    const runtime = this.runtime;
    if (runtime === undefined) {
      const failure =
        this.startupError ??
        new CommonsPluginError('COMMONS_PLUGIN_NOT_CONFIGURED', 'DSH Commons is not configured');
      return { configured: false, error: startupErrorBody(failure) };
    }

    await this.refreshAdminToken(runtime);
    const statuses = await this.gatewayStatuses(runtime);
    const byAlias = new Map(statuses.map((status) => [status.alias, status]));

    const local = runtime.config.node;
    const node =
      local === undefined
        ? undefined
        : this.statusEntry(local.alias, local.endpoint, byAlias.get(local.alias));

    return {
      configured: true,
      identity: { nodeId: runtime.identity.nodeId },
      subject: runtime.summary.subject,
      ...(node === undefined ? {} : { node }),
      peers: runtime.config.peers.map((peer) =>
        this.statusEntry(peer.alias, peer.endpoint, byAlias.get(peer.alias), peer.nodeId),
      ),
      admin: {
        enabled: runtime.config.admin.enabled,
        tokenConfigured: runtime.adminToken !== undefined,
        writable: this.credentials() !== undefined,
      },
      tools: {
        catalog: CATALOG_TOOL_NAME,
        autoEnable: [...runtime.config.tools.autoEnable],
      },
      limits: { ...runtime.config.limits },
      version: this.version,
    };
  }

  async catalog(input: CatalogRequest): Promise<unknown> {
    const runtime = this.requireRuntime();
    const gateway = runtime.gateway;
    switch (input.action) {
      case 'local': {
        const alias = runtime.config.node?.alias;
        if (alias === undefined) {
          throw new CommonsPluginError(
            'COMMONS_PLUGIN_UNKNOWN_NODE',
            'no local node is configured',
          );
        }
        return gateway.catalog(alias);
      }
      case 'peer': {
        if (gateway.node(input.node) === undefined) throw unknownNodeError(input.node);
        return gateway.catalog(input.node);
      }
      case 'manifest': {
        const node = gateway.node(input.node);
        if (node === undefined) throw unknownNodeError(input.node);
        const manifest = await gateway.manifest(input.node, input.capabilityId, input.version);
        return {
          node: nodeView(node),
          manifest,
          toolName: capabilityToolName({
            nodeAlias: input.node,
            capabilityId: manifest.id,
          }),
        };
      }
    }
  }

  async tools(input: ToolsRequest): Promise<unknown> {
    switch (input.action) {
      case 'list': {
        const runtime = this.requireRuntime();
        return {
          tools: runtime.enablement.list(input.sessionId).map(toolView),
          catalogTool: CATALOG_TOOL_NAME,
        };
      }
      case 'enable': {
        const ref = await this.enableCapability(input.sessionId, input);
        return { tool: toolView(ref) };
      }
      case 'disable': {
        return this.disableCapability(input.sessionId, input.toolName);
      }
    }
  }

  async invoke(input: InvokeRequest): Promise<unknown> {
    const runtime = this.requireRuntime();
    const localAlias = runtime.config.node?.alias;
    if (localAlias !== undefined && input.node === localAlias) {
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_LOCAL_NOT_INVOCABLE',
        `node alias "${input.node}" is the local node and cannot be invoked by the plugin`,
        { node: input.node },
      );
    }
    if (runtime.gateway.node(input.node) === undefined) throw unknownNodeError(input.node);
    const result = await this.invokeNode(
      input.node,
      { id: input.capabilityId, version: input.version },
      input.input as InvokeInputValue,
      input.idempotencyKey,
    );
    return { result };
  }

  async admin(input: AdminRequest): Promise<unknown> {
    const runtime = this.requireRuntime();
    await this.refreshAdminToken(runtime);
    const admin = runtime.gateway.admin;
    if (admin === undefined) throw this.adminUnavailableError(runtime, input.action);

    switch (input.action) {
      case 'grants.list':
        return ensureEnvelope('grants', await admin.listGrants(input.limit));
      case 'grants.create':
        return ensureEnvelope(
          'grant',
          await admin.createGrant({
            subject: input.subject,
            capabilityId: input.capabilityId,
            scopes: input.scopes,
            ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }),
          }),
        );
      case 'grants.revoke':
        return ensureEnvelope('grant', await admin.revokeGrant(input.grantId));
      case 'peers.list':
        return ensureEnvelope('peers', await admin.listPeers(input.includeRevoked));
      case 'peers.upsert':
        return ensureEnvelope('peer', await admin.upsertPeer(input as UpsertPeerInput));
      case 'peers.revoke':
        return ensureEnvelope('peer', await admin.revokePeer(input.nodeId));
      case 'audit.list':
        return ensureEnvelope('invocations', await admin.listAudit(input.limit));
      case 'catalog.publish':
        return ensureEnvelope(
          'capability',
          await admin.publish(input.manifest as unknown as PublishManifest),
        );
      case 'catalog.retire':
        return ensureEnvelope('capability', await admin.retire(input.capabilityId, input.version));
      case 'im.publish':
        return ensureEnvelope(
          'published',
          await admin.publishIm(input.channelId, input.peerNodeId),
        );
    }
  }

  async secretsStatus(): Promise<unknown> {
    const runtime = this.requireRuntime();
    const key = runtime.config.admin.tokenKey;
    const envValue = process.env[key];
    const envConfigured = typeof envValue === 'string' && envValue.length > 0;
    const credentials = this.credentials();

    if (credentials === undefined) {
      return {
        key,
        configured: envConfigured,
        ...(envConfigured ? { source: 'environment' } : {}),
        writable: false,
      };
    }

    try {
      const info = await credentials.describe(key);
      const source = info.source ?? (envConfigured ? 'environment' : undefined);
      return {
        key,
        configured: info.configured || envConfigured,
        ...(source === undefined ? {} : { source }),
        writable: info.writable,
      };
    } catch (error) {
      this.log('warn', `dsh-commons: credential describe failed for ${key}: ${messageOf(error)}`);
      return {
        key,
        configured: envConfigured,
        ...(envConfigured ? { source: 'environment' } : {}),
        writable: false,
      };
    }
  }

  async writeSecret(input: SecretsWriteRequest): Promise<unknown> {
    const runtime = this.requireRuntime();
    const tokenKey = runtime.config.admin.tokenKey;
    if (input.key !== undefined && input.key !== tokenKey) {
      throw Object.assign(
        new Error(`only the configured admin token key "${tokenKey}" can be written here`),
        { code: 'BAD_REQUEST' },
      );
    }

    const credentials = this.credentials();
    if (credentials === undefined) {
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE',
        'this DSH profile exposes no credential store; export the admin token as an environment variable instead',
        { key: tokenKey },
      );
    }

    try {
      if (input.clear === true) {
        await credentials.unset(tokenKey);
      } else if (input.value !== undefined) {
        await credentials.set(tokenKey, input.value);
      }
    } catch (error) {
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE',
        `writing the admin token failed: ${messageOf(error)}`,
        { key: tokenKey },
      );
    }

    await this.refreshAdminToken(runtime);
    return this.secretsStatus();
  }

  private requireRuntime(): RuntimeState {
    if (this.runtime !== undefined) return this.runtime;
    throw (
      this.startupError ??
      new CommonsPluginError('COMMONS_PLUGIN_NOT_CONFIGURED', 'DSH Commons is not configured')
    );
  }

  private credentials(): CredentialStoreLike | undefined {
    const value = this.ctx.get('credentials');
    if (value === undefined || value === null) return undefined;
    return value as CredentialStoreLike;
  }

  private async resolveAdminToken(config: DshCommonsConfig): Promise<string | undefined> {
    const key = config.admin.tokenKey;
    const credentials = this.credentials();
    if (credentials !== undefined) {
      try {
        const resolved = await credentials.resolve(key);
        if (resolved !== undefined && resolved.value.length > 0) return resolved.value;
      } catch (error) {
        this.log('warn', `dsh-commons: credential lookup failed for ${key}: ${messageOf(error)}`);
      }
    }
    const fromEnv = process.env[key];
    return typeof fromEnv === 'string' && fromEnv.length > 0 ? fromEnv : undefined;
  }

  /** Re-read the admin token; rebuild the gateway only when it changed. */
  private async refreshAdminToken(runtime: RuntimeState): Promise<void> {
    const token = await this.resolveAdminToken(runtime.config);
    if (token === runtime.adminToken) return;
    runtime.adminToken = token;
    runtime.gateway = this.buildGateway(runtime.config, runtime.identity, token);
  }

  private buildGateway(
    config: DshCommonsConfig,
    identity: NodeIdentity,
    adminToken: string | undefined,
  ): CommonsGateway {
    return new CommonsGateway({
      identity,
      ...(config.node === undefined
        ? {}
        : { node: { alias: config.node.alias, endpoint: config.node.endpoint } }),
      peers: config.peers.map((peer) => ({
        alias: peer.alias,
        endpoint: peer.endpoint,
        nodeId: peer.nodeId,
        publicKeyJwk: peer.publicKeyJwk,
      })),
      ...(config.subject === undefined ? {} : { subject: config.subject }),
      ...(adminToken === undefined
        ? {}
        : { admin: { token: adminToken, auth: config.admin.auth } }),
      timeoutMs: config.limits.timeoutMs,
      envelopeTtlSeconds: config.limits.envelopeTtlSeconds,
    });
  }

  private async gatewayStatuses(runtime: RuntimeState): Promise<readonly GatewayNodeStatus[]> {
    try {
      return await runtime.gateway.status();
    } catch (error) {
      this.log('warn', `dsh-commons: node status probe failed: ${messageOf(error)}`);
      return [];
    }
  }

  private statusEntry(
    alias: string,
    endpoint: string,
    status: GatewayNodeStatus | undefined,
    fallbackNodeId?: string,
  ): Record<string, unknown> {
    const nodeId = status?.nodeId ?? fallbackNodeId;
    return {
      alias,
      endpoint,
      ...(nodeId === undefined ? {} : { nodeId }),
      ...(status?.name === undefined ? {} : { name: status.name }),
      online: status?.online ?? false,
      ...(status?.error === undefined ? {} : { error: status.error }),
    };
  }

  private adminUnavailableError(runtime: RuntimeState, action: string): CommonsPluginError {
    const hint =
      runtime.config.node === undefined
        ? 'no local node is configured (set node.endpoint)'
        : `no admin token is configured; store one under the credential or environment name ${runtime.config.admin.tokenKey}`;
    return new CommonsPluginError(
      'COMMONS_PLUGIN_ADMIN_DISABLED',
      `DSH Commons admin API is unavailable: ${hint}`,
      { action },
    );
  }

  private catalogSource(): CatalogSource {
    return {
      nodes: () =>
        this.requireRuntime()
          .gateway.nodes()
          .map((node) => ({
            alias: node.alias,
            kind: node.kind,
          })),
      catalog: (alias: string) => this.requireRuntime().gateway.catalog(alias),
    };
  }

  private invokeNode(
    node: string,
    capability: { readonly id: string; readonly version: string },
    input: InvokeInputValue,
    idempotencyKey?: string,
  ): Promise<InvokeResultLike> {
    return this.requireRuntime().gateway.invoke({
      node,
      capability,
      input,
      ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
    });
  }

  private onAgentCreated(sessionId: string): void {
    const runtime = this.runtime;
    if (runtime === undefined) return;
    for (const ref of runtime.config.tools.autoEnable) {
      const parsed = parseCapabilityRef(ref);
      if (parsed === undefined) {
        this.log('warn', `dsh-commons: ignoring invalid tools.autoEnable entry "${ref}"`);
        continue;
      }
      void this.enableCapability(sessionId, {
        node: parsed.alias,
        capabilityId: parsed.capabilityId,
        version: parsed.version,
      }).catch((error: unknown) => {
        this.log(
          'warn',
          `dsh-commons: auto-enable failed for "${ref}" in session ${sessionId}: ${messageOf(error)}`,
        );
      });
    }
  }

  private async enableCapability(
    sessionId: string,
    input: EnableCapabilityInput,
  ): Promise<EnabledToolRef> {
    const runtime = this.requireRuntime();
    const agent = this.ctx.agents.get(sessionId);
    if (agent === undefined) {
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_SESSION_NOT_LIVE',
        `session ${sessionId} has no live agent; open the session and retry`,
        { sessionId },
      );
    }
    const node = runtime.gateway.node(input.node);
    if (node === undefined) throw unknownNodeError(input.node);

    const toolName = capabilityToolName({
      nodeAlias: input.node,
      capabilityId: input.capabilityId,
    });
    const existing = runtime.enablement.get(sessionId, toolName);
    if (existing !== undefined) {
      if (existing.version === input.version) return existing;
      this.disposeTool(sessionId, toolName);
    }

    const manifest = await runtime.gateway.manifest(input.node, input.capabilityId, input.version);
    const definition: ToolDefinitionLike = createCapabilityTool({
      manifest,
      nodeAlias: input.node,
      nodeId: node.nodeId,
      invoke: (request) =>
        this.invokeNode(input.node, request.capability, request.input, request.idempotencyKey),
      maxChars: runtime.config.limits.maxOutputChars,
    });

    let disposer: () => void;
    try {
      disposer = agent.ctx.tools.register(definition);
    } catch (error) {
      // A concurrent enable of the same capability may have won the race.
      const concurrent = runtime.enablement.get(sessionId, definition.name);
      if (concurrent !== undefined) return concurrent;
      throw error;
    }

    const ref: EnabledToolRef = {
      sessionId,
      nodeAlias: input.node,
      nodeId: node.nodeId,
      capabilityId: manifest.id,
      version: manifest.version,
      toolName: definition.name,
      title: manifest.title,
    };
    runtime.enablement.enable(ref);
    const session = this.sessionTools.get(sessionId) ?? new Map<string, () => void>();
    session.set(ref.toolName, disposer);
    this.sessionTools.set(sessionId, session);
    return ref;
  }

  private disableCapability(
    sessionId: string,
    toolName: string,
  ): { removed: boolean; toolName: string } {
    const runtime = this.requireRuntime();
    const existing = runtime.enablement.get(sessionId, toolName);
    if (existing === undefined) {
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_TOOL_UNKNOWN',
        `tool "${toolName}" is not enabled for session ${sessionId}`,
        { sessionId, toolName },
      );
    }
    this.disposeTool(sessionId, toolName);
    return { removed: true, toolName };
  }

  private disposeTool(sessionId: string, toolName: string): void {
    const session = this.sessionTools.get(sessionId);
    const disposer = session?.get(toolName);
    if (disposer !== undefined) {
      try {
        disposer();
      } catch (error) {
        this.log('warn', `dsh-commons: failed to release tool "${toolName}": ${messageOf(error)}`);
      }
      session?.delete(toolName);
      if (session?.size === 0) this.sessionTools.delete(sessionId);
    }
    this.runtime?.enablement.disable(sessionId, toolName);
  }

  /** Drop every capability tool of one session (agent disposal or plugin unload). */
  private releaseSession(sessionId: string): void {
    const session = this.sessionTools.get(sessionId);
    if (session !== undefined) {
      for (const [toolName, disposer] of session) {
        try {
          disposer();
        } catch (error) {
          this.log(
            'warn',
            `dsh-commons: failed to release tool "${toolName}": ${messageOf(error)}`,
          );
        }
      }
      this.sessionTools.delete(sessionId);
    }
    this.runtime?.enablement.dropSession(sessionId);
  }

  private releaseAll(): void {
    for (const sessionId of this.sessionTools.keys()) this.releaseSession(sessionId);
    this.runtime?.enablement.sessions().forEach((sessionId) => {
      this.runtime?.enablement.dropSession(sessionId);
    });
  }
}

/**
 * DSH Host plugin entry point.
 *
 * Startup is tolerant by design: a bad config or unreadable key keeps the
 * plugin mounted so the panel can explain the problem, but registers no tools.
 */
export async function apply(ctx: PluginContextLike, rawConfig?: unknown): Promise<void> {
  const log: RouteLogger = (level, message) => {
    try {
      const logger = ctx.logger;
      logger?.[level]?.(message);
    } catch {
      // Logging must never break plugin activation.
    }
  };
  const host = new CommonsPluginHost(ctx, log);
  await host.start(rawConfig);
  host.install();
  registerCommonsRoutes(ctx, host, log);
}
