/**
 * Host half of the DSH Commons bundle.
 *
 * The plugin exposes the catalog and the owner-scoped control tool.
 * Capability tools are registered on a live agent's own tool registry only
 * after an explicit panel request, and are released on disable, agent disposal
 * and plugin unload. A right-side panel talks to the plugin through exact
 * `/api` Fetch routes; this module owns configuration, identity, the outbound
 * gateway and the session-scoped enablement state.
 */
import { readFileSync } from 'node:fs';
import {
  DshError,
  NODE_SERVER_FEATURES,
  nodeIdFromPublicKey,
  type NodeDescriptor,
  type NodeRootAdminStatus,
  type NodeServerFeature,
} from '@dsh-commons/protocol';
import {
  CATALOG_TOOL_NAME,
  capabilityToolName,
  CommonsGateway,
  CommonsPluginError,
  createAdminGateway,
  createRootAdminGateway,
  createCapabilityTool,
  createCatalogTool,
  dshCommonsConfigSchema,
  EnablementStore,
  getNodeDescriptor,
  loadIdentity,
  parseCommunityPluginConfig,
  parseCapabilityRef,
  parseDshCommonsConfig,
  redactedConfigSummary,
} from '@dsh-commons/dsh-adapter';
import {
  ManagedNodes,
  type ManagedNodeConnection,
  type ManagedNodeWrite,
} from './managed-nodes.js';
import { CommunityBridge } from './community/bridge.js';
import { CommonsControl, createControlTool, type ControlHost } from './control.js';
import { executeCommunityControl } from './control-community.js';
import { mountControlIpc } from './control-ipc.js';
import { OnboardingStorage } from './onboarding-storage.js';
import { PluginSettings } from './settings.js';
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
  type ManagedNodeStatus,
  type ManagedNodeStatusRequest,
  type ManagedNodeTarget,
  type NodeCommunityOperatorRequest,
  type NodeCredentialRequest,
  type NodeFeatureStatuses,
  type NodeFeatureSupport,
  type NodeSettingsRequest,
  type RouteHost,
  type RouteLogger,
  type RootAdminRequest,
  type SecretsWriteRequest,
  type ToolsRequest,
} from './routes.js';

/** DSH plugin name declared by the Loader row. */
export const name = 'dsh-commons';

/** Community and settings can mount before the optional agent services arrive. */
export const inject: string[] = [];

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

const nodeFeatures = Object.keys(NODE_SERVER_FEATURES) as NodeServerFeature[];

function advertisedFeatures(advertised: string[]): NodeFeatureStatuses {
  const features: NodeFeatureStatuses = {};
  for (const feature of nodeFeatures) {
    features[feature] = advertised.includes(feature) ? 'supported' : 'unsupported';
  }
  return features;
}

async function probeNodeFeature(read: () => Promise<unknown>): Promise<NodeFeatureSupport> {
  try {
    await read();
    return 'supported';
  } catch (error) {
    return error instanceof DshError && error.code === 'NOT_FOUND' ? 'unsupported' : 'unknown';
  }
}

function nodeAdminRejection(error: unknown) {
  if (!(error instanceof DshError)) return undefined;
  if (
    error.code === 'UNAUTHENTICATED' ||
    error.code === 'FORBIDDEN' ||
    error.code === 'SCOPE_INSUFFICIENT'
  ) {
    return error.code;
  }
  if (error.code === 'BAD_REQUEST' && isRecord(error.details)) {
    if (error.details['status'] === 401) return 'UNAUTHENTICATED';
    if (error.details['status'] === 403) return 'FORBIDDEN';
  }
  return undefined;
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
  readonly settings: PluginSettings;
  readonly onboarding: OnboardingStorage;
  readonly managedNodes: ManagedNodes;
  readonly control: CommonsControl;
  private communityError?: CommonsPluginError;
  private readonly adminConfig?: DshCommonsConfig['admin'];
  private toolContext?: PluginContextLike;
  private starting?: Promise<void>;
  private disposed = false;

  private runtime: RuntimeState | undefined;
  private startupError: CommonsPluginError | undefined;
  private lastHealth?: readonly GatewayNodeStatus[];
  private probing?: Promise<void>;
  private readonly sessionTools = new Map<string, Map<string, () => void>>();

  constructor(
    private readonly ctx: PluginContextLike,
    private readonly log: RouteLogger,
    private readonly rawConfig: unknown,
  ) {
    this.settings = new PluginSettings(ctx, rawConfig, () => this.startCapabilities());
    const profile = ctx.get('profileContext');
    this.onboarding = new OnboardingStorage(profile);
    this.managedNodes = new ManagedNodes(profile, () => this.credentials());
    const admin = dshCommonsConfigSchema.shape.admin;
    this.adminConfig = admin.safeParse(isRecord(rawConfig) ? rawConfig.admin : undefined).data;
    ctx.effect(
      () => () => {
        this.disposed = true;
      },
      'dsh-commons: deactivate host',
    );
    try {
      const community = parseCommunityPluginConfig(rawConfig);
      if (community.enabled) {
        this.community = new CommunityBridge(
          community,
          profile,
          () => this.credentials(),
          (origin, nodeId) => this.managedNodes.rootCredential(origin, nodeId),
        );
      }
    } catch (error) {
      this.communityError =
        error instanceof CommonsPluginError
          ? error
          : new CommonsPluginError(
              'COMMONS_PLUGIN_CONFIG_INVALID',
              'DSH Commons could not initialize community services.',
            );
      this.log('warn', this.communityError.message);
    }
    this.control = new CommonsControl(profile, {
      settings: () => this.settings.read(),
      saveSettings: (input) => this.settings.write(input),
      connect: (input, signal) => this.connectControlNode(input, signal),
      status: () => this.controlStatus(),
      credentialStatus: () => this.secretsStatus(),
      setCredential: (input) => this.writeSecret(input),
      bootstrapTarget: async (origin, signal) => {
        if (!this.community) throw new DshError('IM_FEATURE_UNAVAILABLE', 'Community is disabled.');
        return this.community.controlBootstrapTarget(origin, signal);
      },
      bootstrap: (input, id, signal, expectedOwner) =>
        this.bootstrapControlPackage(input, id, signal, expectedOwner),
      diagnostics: () => ({
        nodeError: this.startupError?.code,
        communityError: this.communityError?.code,
        settingsWritable: this.settings.read().writable,
      }),
      community: async (action, input, context) =>
        executeCommunityControl(this.community, action, input, context),
    });
  }

  /** A repaired file can be retried even when Loader sees an identical profile row. */
  startCapabilities(): Promise<void> {
    if (this.disposed || this.runtime) return Promise.resolve();
    this.starting ??= this.loadCapabilities().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  private async loadCapabilities(): Promise<void> {
    const rawConfig = this.rawConfig;
    try {
      const config = parseDshCommonsConfig(
        this.communityError && isRecord(rawConfig)
          ? { ...rawConfig, community: undefined }
          : rawConfig,
      );
      const identity = await loadIdentity(config);
      if (this.disposed) return;
      this.runtime = {
        config,
        identity,
        summary: redactedConfigSummary(config, identity),
        enablement: new EnablementStore(),
        gateway: this.buildGateway(config, identity, undefined),
        adminToken: undefined,
      };
      this.startupError = undefined;
      this.installTools(this.runtime);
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
      if (failure.code !== 'COMMONS_PLUGIN_NOT_CONFIGURED')
        this.log(
          'warn',
          `dsh-commons: capabilities unavailable: ${failure.code}: ${failure.message}`,
        );
    }
  }

  private installTools(runtime: RuntimeState): void {
    this.ctx.inject(['tools', 'agents'], (scope) => {
      this.toolContext = scope;
      scope.effect(
        () =>
          scope.tools.register(
            createCatalogTool(this.catalogSource(), {
              maxChars: runtime.config.limits.maxOutputChars,
            }),
          ),
        'dsh-commons: commons_catalog tool',
      );
      scope.effect(
        () =>
          scope.on('agent/created', ({ agent }) => {
            this.onAgentCreated(agent.id);
          }),
        'dsh-commons: agent/created listener',
      );
      scope.effect(
        () =>
          scope.on('agent/disposed', ({ agent }) => {
            this.releaseSession(agent.id);
          }),
        'dsh-commons: agent/disposed listener',
      );
      scope.effect(
        () => () => {
          this.toolContext = undefined;
          this.releaseAll();
        },
        'dsh-commons: release session tools',
      );
    });
  }

  adminEnabled(): boolean {
    return this.adminConfig?.enabled === true;
  }

  async onboardingEligible(): Promise<boolean> {
    if (
      this.runtime !== undefined ||
      this.startupError?.code !== 'COMMONS_PLUGIN_NOT_CONFIGURED' ||
      !this.settings.isDefault()
    ) {
      return false;
    }
    return !(await this.secretsStatus()).configured;
  }

  private adminTokenKey(): string {
    if (!this.adminConfig)
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_CONFIG_INVALID',
        'Correct the admin credential settings before storing a token.',
      );
    return this.adminConfig.tokenKey;
  }

  diagnostics() {
    const failure = this.startupError;
    return {
      ...(failure && failure.code !== 'COMMONS_PLUGIN_NOT_CONFIGURED'
        ? { error: startupErrorBody(failure) }
        : {}),
      ...(this.communityError ? { communityError: startupErrorBody(this.communityError) } : {}),
    };
  }

  async status(cachedHealth = false): Promise<unknown> {
    const runtime = this.runtime;
    const base = { version: this.version, control: { version: 1 }, ...this.diagnostics() };
    if (runtime === undefined) {
      return {
        ...base,
        configured: false,
        ...(this.adminEnabled() ? { admin: { enabled: true } } : {}),
      };
    }

    this.probing ??= Promise.all([
      this.refreshAdminToken(runtime).catch(() => {
        this.log('warn', 'dsh-commons: could not refresh the admin credential status');
      }),
      this.gatewayStatuses(runtime),
    ])
      .then(([, statuses]) => {
        this.lastHealth = statuses;
      })
      .finally(() => {
        this.probing = undefined;
      });
    if (!cachedHealth) await this.probing;
    const byAlias = new Map(this.lastHealth?.map((status) => [status.alias, status]));

    const local = runtime.config.node;
    const node =
      local === undefined
        ? undefined
        : this.statusEntry(local.alias, local.endpoint, byAlias.get(local.alias));

    return {
      configured: true,
      ...(this.lastHealth === undefined && runtime.gateway.nodes().length
        ? { healthPending: true }
        : {}),
      identity: { nodeId: runtime.identity.nodeId },
      subject: runtime.summary.subject,
      ...(node === undefined ? {} : { node }),
      peers: runtime.config.peers.map((peer) =>
        this.statusEntry(peer.alias, peer.endpoint, byAlias.get(peer.alias), peer.nodeId),
      ),
      admin: {
        enabled: runtime.config.admin.enabled,
        ...(this.lastHealth === undefined
          ? {}
          : { tokenConfigured: runtime.adminToken !== undefined }),
        writable: this.credentials() !== undefined,
      },
      tools: {
        catalog: CATALOG_TOOL_NAME,
        autoEnable: [...runtime.config.tools.autoEnable],
      },
      limits: { ...runtime.config.limits },
      ...base,
    };
  }

  private async controlStatus() {
    const value = await this.status();
    if (!isRecord(value)) return {};
    const brief = (entry: unknown) => {
      if (!isRecord(entry)) return undefined;
      const endpoint = typeof entry.endpoint === 'string' ? URL.parse(entry.endpoint) : undefined;
      return {
        alias: entry.alias,
        origin: endpoint?.origin,
        nodeId: entry.nodeId,
        online: entry.online,
      };
    };
    const peers: unknown[] = Array.isArray(value.peers) ? value.peers : [];
    return {
      configured: value.configured,
      version: value.version,
      identity: value.identity,
      node: brief(value.node),
      peers: peers.map(brief).filter(Boolean),
      admin: value.admin,
      error: this.startupError?.code,
    };
  }

  private async connectControlNode(
    { endpoint, keyFile, alias, revision }: Parameters<ControlHost['connect']>[0],
    signal?: AbortSignal,
  ) {
    const current = this.settings.read();
    if (current.revision !== revision)
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_SETTINGS_CONFLICT',
        'Read current settings before retrying.',
      );
    const config = dshCommonsConfigSchema.parse({
      ...current.config,
      identity: { keyFile },
      node: { alias, endpoint },
    });
    const resolved = parseDshCommonsConfig(config, { env: {} });
    const identity = await loadIdentity(resolved);
    const gateway = this.buildGateway(resolved, identity, undefined);
    const descriptor = await gateway.descriptor(alias);
    if (nodeIdFromPublicKey(descriptor.publicKey) !== identity.nodeId)
      throw new DshError(
        'CATALOG_SIGNATURE_INVALID',
        'The node descriptor did not match the selected key.',
      );
    signal?.throwIfAborted();
    await this.settings.write({ config, revision });
    const saved = this.settings.read();
    return {
      ...saved.config.node,
      nodeId: descriptor.nodeId,
      name: descriptor.name,
      online: true,
      keyFile,
      revision: saved.revision,
    };
  }

  private async bootstrapControlPackage(
    { origin, title }: Parameters<ControlHost['bootstrap']>[0],
    id: string,
    signal?: AbortSignal,
    expectedOwner?: string,
  ) {
    if (!this.community) throw new DshError('IM_FEATURE_UNAVAILABLE', 'Community is disabled.');
    return this.community.controlBootstrap(
      origin,
      async (account) => {
        const runtime = this.requireRuntime();
        const node = runtime.config.node;
        const endpoint = node ? URL.parse(node.endpoint) : null;
        if (
          !node ||
          !endpoint ||
          endpoint.href !== `${account.origin}/` ||
          (endpoint.protocol !== 'https:' &&
            !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)) ||
          account.nodeId !== runtime.identity.nodeId
        ) {
          throw new DshError(
            'IM_COMMUNITY_UNVERIFIED',
            'The signed-in site must match the configured local node.',
          );
        }
        const descriptor = await runtime.gateway.descriptor(node.alias);
        if (nodeIdFromPublicKey(descriptor.publicKey) !== account.nodeId)
          throw new DshError(
            'IM_COMMUNITY_UNVERIFIED',
            'The configured node identity differs from the site identity.',
          );
        signal?.throwIfAborted();
        if (!runtime.config.admin.enabled)
          throw new CommonsPluginError('COMMONS_PLUGIN_ADMIN_DISABLED', 'Enable node management.');
        await this.refreshAdminToken(runtime);
        const admin = runtime.gateway.admin;
        if (!admin)
          throw new CommonsPluginError(
            'COMMONS_PLUGIN_ADMIN_DISABLED',
            'Configure a node management credential.',
          );
        return admin.bootstrapCommunityPackage({
          key: `control-${id}`,
          title,
          ownerAccountId: account.ownerAccountId,
        });
      },
      signal,
      expectedOwner,
    );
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

  async saveManagedNode(input: ManagedNodeWrite) {
    return this.managedNodes.save(input, async (connection) => {
      const nodeId =
        !connection.token || connection.nodeId
          ? (await this.verifiedNodeDescriptor(connection.endpoint, connection.nodeId)).nodeId
          : undefined;
      if (connection.token)
        await this.verifyNodeAdminCredential({ ...connection, token: connection.token });
      return nodeId;
    });
  }

  private async verifyNodeAdminCredential(connection: ManagedNodeConnection) {
    const admin = createAdminGateway({
      ...connection,
      timeoutMs: this.runtime?.config.limits.timeoutMs,
    });
    try {
      await admin.listPeers();
    } catch (error) {
      // Only the probe outcome belongs in the response. An upstream node can echo its credential.
      const rejection = nodeAdminRejection(error);
      const code = rejection ?? (error instanceof DshError ? error.code : 'INTERNAL_ERROR');
      const message = rejection
        ? 'The node denied administration. Ask its administrator to check the credential and its permissions, then enter it again.'
        : 'Could not verify administration. Check the node address and ask its administrator whether the management API is available.';
      throw new DshError(code, message);
    }
  }

  async replaceNodeCredential({ target, token, auth }: NodeCredentialRequest) {
    if ('id' in target) {
      const node = await this.managedNodes.target(target.id, target.revision);
      const next = await this.managedNodes.save(
        {
          id: node.id,
          revision: node.revision,
          name: node.name,
          endpoint: node.endpoint,
          auth: auth ?? node.auth,
          token,
        },
        async (connection) => {
          const { nodeId } = await this.verifiedNodeDescriptor(
            connection.endpoint,
            connection.nodeId,
          );
          await this.verifyNodeAdminCredential({ ...connection, token });
          return nodeId;
        },
      );
      return { target: { id: next.id, revision: next.revision } };
    }

    const runtime = this.requireRuntime();
    const endpoint = this.localAdminEndpoint(target.localEndpoint);
    if (!runtime.config.admin.enabled)
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_ADMIN_DISABLED',
        'Local node administration is disabled. Enable it in Plugin settings, then return here to replace the credential.',
      );
    const method = runtime.config.admin.auth ?? 'token';
    if (auth !== undefined && auth !== method)
      throw new DshError(
        'BAD_REQUEST',
        'Change the local node authentication method in Plugin settings, then enter the credential again.',
      );
    const { name } = await this.verifiedNodeDescriptor(endpoint);
    await this.verifyNodeAdminCredential({ name, endpoint, auth: method, token });
    if (this.disposed)
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_SETTINGS_CONFLICT',
        'Plugin settings changed while verifying the credential. Return to the node list and select the local node again.',
      );
    await this.writeSecret({ value: token });
    return { target };
  }

  private async verifiedNodeDescriptor(endpoint: string, expected?: string) {
    const descriptor = await getNodeDescriptor(endpoint, {
      timeoutMs: this.runtime?.config.limits.timeoutMs,
    });
    if (expected && expected !== descriptor.nodeId) {
      throw new DshError(
        'AUDIENCE_MISMATCH',
        'The connection now points to a different node. Ask the node administrator to confirm its address and identity.',
      );
    }
    return descriptor;
  }

  private managedNodeTarget(target: ManagedNodeTarget) {
    return 'id' in target
      ? this.managedNodes.target(target.id, target.revision)
      : { endpoint: this.localAdminEndpoint(target.localEndpoint), nodeId: undefined };
  }

  private async verifiedRootStatus(
    gateway: ReturnType<typeof createRootAdminGateway>,
    nodeId: string,
    credential?: string,
  ): Promise<NodeRootAdminStatus> {
    const status = await gateway.status(credential);
    if (status.nodeId !== nodeId)
      throw new DshError(
        'AUDIENCE_MISMATCH',
        'The node returned a different identity. Select the node again and check its address.',
      );
    return status;
  }

  async rootAdmin(input: RootAdminRequest): Promise<NodeRootAdminStatus> {
    const { endpoint, nodeId: expected } = await this.managedNodeTarget(input.target);
    const { nodeId } = await this.verifiedNodeDescriptor(endpoint, expected);
    const root = createRootAdminGateway({
      endpoint,
      timeoutMs: this.runtime?.config.limits.timeoutMs,
    });
    let credential = await this.managedNodes.rootCredential(endpoint, nodeId);
    const status = await this.verifiedRootStatus(root, nodeId, credential).catch(
      (error: unknown) => {
        if (error instanceof DshError && error.code === 'NOT_FOUND') {
          return { nodeId, state: 'unavailable', administrator: false } as const;
        }
        throw error;
      },
    );
    if (input.action === 'status' || status.administrator) return status;
    if (status.state === 'claimed')
      throw new DshError(
        'NODE_ROOT_ALREADY_CLAIMED',
        'Root is already claimed. Open the DSH profile that claimed it or contact the node administrator.',
      );
    if (status.state === 'unavailable')
      throw new DshError(
        'NODE_ROOT_CLAIM_UNAVAILABLE',
        'Root setup is unavailable. Ask the node administrator to check the node version and root setup configuration.',
      );
    credential ??= await this.managedNodes.rootCredential(endpoint, nodeId, true);
    return root.claim({ nodeId, setupCode: input.setupCode, credential });
  }

  private localAdminEndpoint(expected?: string): string {
    const endpoint = this.requireRuntime().config.node?.endpoint;
    if (!endpoint || (expected !== undefined && expected !== endpoint)) {
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_SETTINGS_CONFLICT',
        'The local node address changed. Return to the node list and select it again.',
      );
    }
    return endpoint;
  }

  /** An absent root credential returns undefined. A rejected root credential returns null. */
  private async rootAdminGateway(
    endpoint: string,
    nodeId: string,
    allowRoot = true,
  ): Promise<AdminGateway | null | undefined> {
    const token = await this.managedNodes.rootCredential(endpoint, nodeId);
    if (!token) return undefined;
    if (!allowRoot) return null;
    const timeoutMs = this.runtime?.config.limits.timeoutMs;
    const status = await this.verifiedRootStatus(
      createRootAdminGateway({ endpoint, timeoutMs }),
      nodeId,
      token,
    ).catch((error: unknown) => {
      if (nodeAdminRejection(error) || (error instanceof DshError && error.code === 'NOT_FOUND'))
        return null;
      throw error;
    });
    if (!status?.administrator) return status?.state === 'available' ? undefined : null;
    return createAdminGateway({ name: 'Root', endpoint, timeoutMs, token, auth: 'token' });
  }

  private async managementGateway(
    target: ManagedNodeTarget,
    endpoint: string,
    nodeId: string,
    allowRoot = true,
  ) {
    let configured: AdminGateway | undefined;
    if ('id' in target) {
      const connection = await this.managedNodes.savedConnection(target.id, target.revision);
      if (connection) {
        configured = createAdminGateway({
          ...connection,
          timeoutMs: this.runtime?.config.limits.timeoutMs,
        });
      }
    } else {
      const runtime = this.requireRuntime();
      if (runtime.config.admin.enabled) {
        await this.refreshAdminToken(runtime);
        if (runtime.config.node?.endpoint === endpoint) configured = runtime.gateway.admin;
      }
    }
    const root = await this.rootAdminGateway(endpoint, nodeId, allowRoot).catch(
      (error: unknown) => {
        if (!configured || (error instanceof DshError && error.code === 'AUDIENCE_MISMATCH'))
          throw error;
        return undefined;
      },
    );
    return { root: !!root, gateway: root ?? configured, credentialRejected: root === null };
  }

  private async managedNodeStatus(
    target: ManagedNodeTarget,
    checkFeatures: boolean,
  ): Promise<ManagedNodeStatus> {
    let endpoint: string;
    let descriptor: NodeDescriptor;
    try {
      const selected = await this.managedNodeTarget(target);
      endpoint = selected.endpoint;
      descriptor = await this.verifiedNodeDescriptor(endpoint, selected.nodeId);
    } catch {
      return { target };
    }

    const { name, nodeId, server } = descriptor;
    const status: ManagedNodeStatus = { target, name };
    if (server) status.serverVersion = server.version;
    let root = false;
    let gateway: AdminGateway | undefined;
    try {
      const access = await this.managementGateway(
        target,
        endpoint,
        nodeId,
        !server || server.features.includes('node.root-admin'),
      );
      // Root status already verified this credential. Older nodes can verify
      // configured token or IAM credentials through their existing peer API.
      if (!access.root && access.gateway) await access.gateway.listPeers();
      ({ root, gateway } = access);
      status.administrator = root || gateway !== undefined;
      if (!status.administrator && access.credentialRejected) status.credentialRejected = true;
    } catch (error) {
      if (nodeAdminRejection(error)) {
        status.administrator = false;
        status.credentialRejected = true;
      }
    }

    if (checkFeatures) {
      status.features = server
        ? advertisedFeatures(server.features)
        : await this.probeLegacyNodeFeatures(endpoint, nodeId, root, gateway);
    }
    return status;
  }

  private async probeLegacyNodeFeatures(
    endpoint: string,
    nodeId: string,
    root: boolean,
    gateway?: AdminGateway,
  ): Promise<NodeFeatureStatuses> {
    const [rootAdmin, settings] = await Promise.all([
      root
        ? Promise.resolve<NodeFeatureSupport>('supported')
        : probeNodeFeature(() =>
            this.verifiedRootStatus(
              createRootAdminGateway({
                endpoint,
                timeoutMs: this.runtime?.config.limits.timeoutMs,
              }),
              nodeId,
            ),
          ),
      gateway
        ? probeNodeFeature(() => gateway.readNodeSettings(nodeId))
        : Promise.resolve<NodeFeatureSupport>('unknown'),
    ]);
    return { 'node.root-admin': rootAdmin, 'node.settings': settings };
  }

  async managedNodeStatuses({ targets, checkFeatures = false }: ManagedNodeStatusRequest) {
    return {
      nodes: await Promise.all(
        targets.map((target) => this.managedNodeStatus(target, checkFeatures)),
      ),
    };
  }

  async nodeSettings(input: NodeSettingsRequest) {
    const { endpoint, nodeId: expected } = await this.managedNodeTarget(input.target);
    const { nodeId } = await this.verifiedNodeDescriptor(endpoint, expected);
    if (input.action === 'write' && input.nodeId !== nodeId)
      throw new DshError(
        'AUDIENCE_MISMATCH',
        'The node identity changed. Return to the node list, verify its address and select it again.',
      );
    const { gateway } = await this.managementGateway(input.target, endpoint, nodeId);
    if (!gateway)
      throw new DshError(
        'FORBIDDEN',
        'This profile has no administrator access to the selected node. Claim root access in Node Management or ask its administrator for a credential.',
      );
    return input.action === 'read'
      ? gateway.readNodeSettings(nodeId)
      : gateway.writeNodeSettings({ nodeId, revision: input.revision, settings: input.settings });
  }

  async nodeCommunityOperators(input: NodeCommunityOperatorRequest) {
    const { endpoint, nodeId: expected } = await this.managedNodeTarget(input.target);
    const { nodeId, server } = await this.verifiedNodeDescriptor(endpoint, expected);
    if (!server?.features.includes('community.operator-grants'))
      throw new DshError(
        'NOT_FOUND',
        'This node does not offer community operator grants. Ask the node administrator to check that the community service is enabled and the node is up to date.',
      );
    const { gateway } = await this.managementGateway(
      input.target,
      endpoint,
      nodeId,
      server.features.includes('node.root-admin'),
    );
    if (!gateway)
      throw new DshError(
        'FORBIDDEN',
        'This profile has no administrator access to the selected node. Claim root access in Node Management or ask its administrator for a credential.',
      );
    switch (input.action) {
      case 'spaces':
        return gateway.listCommunitySpaces({ q: input.q, cursor: input.cursor });
      case 'members':
        return gateway.listCommunityMembers(input.communityId, {
          q: input.q,
          cursor: input.cursor,
        });
      case 'grant':
        return gateway.grantCommunityOperator(input.communityId, input.accountId);
    }
  }

  private async adminFor(input: AdminRequest): Promise<AdminGateway> {
    if (input.target && 'id' in input.target) {
      const { id, revision } = input.target;
      const node = await this.managedNodes.target(id, revision);
      const connection = await this.managedNodes.savedConnection(id, revision);
      const descriptor = await this.verifiedNodeDescriptor(node.endpoint, node.nodeId).catch(
        (error: unknown) => {
          if (node.nodeId || !connection) throw error;
          return undefined;
        },
      );
      const nodeId = descriptor?.nodeId;
      const root = nodeId
        ? await this.rootAdminGateway(node.endpoint, nodeId).catch((error: unknown) => {
            if (!connection) throw error;
            return undefined;
          })
        : undefined;
      if (root) return root;
      if (connection) {
        return createAdminGateway({
          ...connection,
          timeoutMs: this.runtime?.config.limits.timeoutMs,
        });
      }
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE',
        'This profile has no management credential for the node. Open Node Management to claim root access or ask the node administrator for access.',
      );
    }
    const runtime = this.requireRuntime();
    if (input.target) this.localAdminEndpoint(input.target.localEndpoint);
    await this.refreshAdminToken(runtime);
    const legacy = runtime.gateway.admin;
    const endpoint = runtime.config.node?.endpoint;
    const descriptor = endpoint
      ? await this.verifiedNodeDescriptor(endpoint).catch(() => undefined)
      : undefined;
    const nodeId = descriptor?.nodeId;
    const root =
      endpoint && nodeId
        ? await this.rootAdminGateway(endpoint, nodeId).catch((error: unknown) => {
            if (!legacy) throw error;
            return undefined;
          })
        : undefined;
    const admin = root ?? legacy;
    if (admin === undefined) throw this.adminUnavailableError(runtime, input.action);
    return admin;
  }

  async admin(input: AdminRequest): Promise<unknown> {
    const admin = await this.adminFor(input);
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

  async secretsStatus() {
    const key = this.adminTokenKey();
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
    const tokenKey = this.adminTokenKey();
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
    } catch {
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE',
        'DSH could not store the admin credential in this profile.',
        { key: tokenKey },
      );
    }

    if (this.runtime) await this.refreshAdminToken(this.runtime);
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
      ...(status ? { online: status.online } : this.lastHealth ? { online: false } : {}),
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
    const context = this.toolContext;
    const agent = context?.agents.get(sessionId);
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
    if (this.toolContext !== context || context?.agents.get(sessionId) !== agent)
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_SESSION_NOT_LIVE',
        'The plugin or session was reloaded while enabling the tool.',
      );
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
 * plugin mounted so the panel and owner control can repair it.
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
  const host = new CommonsPluginHost(ctx, log, rawConfig);
  registerCommonsRoutes(ctx, host, log);
  ctx.inject(['tools'], (scope) => {
    scope.effect(
      () => scope.tools.register(createControlTool(host.control)),
      'dsh-commons: commons_control tool',
    );
  });
  ctx.effect(
    () =>
      mountControlIpc(
        ctx.get('profileContext'),
        (request, signal) => host.control.dispatchHeadless(request, signal),
        () =>
          log(
            'warn',
            'Commons local control is unavailable. Check the profile directory permissions and restart DSH.',
          ),
      ),
    'dsh-commons: local control',
  );
  await host.startCapabilities();
}
