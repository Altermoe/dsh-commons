import {
  capabilityManifestSchema,
  DshError,
  isErrorCode,
  type CapabilityManifest,
  type CatalogVerification,
  type Ed25519PublicJwk,
  type JsonValue,
  type NodeDescriptor,
  type VerifiedCatalogEntry,
} from '@dsh-commons/protocol';
import { DshClient, type InvokeResult } from '@dsh-commons/sdk';
import type { NodeIdentity } from './config.js';
import { CommonsPluginError } from './errors.js';
import { scopesFor, subjectFor } from './policy.js';
import type { CatalogSnapshot } from './render.js';

/** Header carrying the node operator token on admin requests. */
const ADMIN_TOKEN_HEADER = 'x-dsh-admin-token';
const MAX_STATUS_ERROR_CHARS = 240;

/** One target the plugin can reach. */
export interface GatewayNode {
  readonly alias: string;
  readonly kind: 'local' | 'peer';
  readonly endpoint: string;
  readonly nodeId: string;
  readonly publicKeyJwk?: Ed25519PublicJwk;
}

/** Health of one target. */
export interface GatewayNodeStatus {
  readonly alias: string;
  readonly kind: 'local' | 'peer';
  readonly endpoint: string;
  readonly nodeId?: string;
  readonly name?: string;
  readonly online: boolean;
  readonly error?: string;
}

/** Gateway construction inputs. */
export interface GatewayOptions {
  readonly identity: NodeIdentity;
  readonly node?: { readonly alias: string; readonly endpoint: string };
  readonly peers: readonly {
    readonly alias: string;
    readonly endpoint: string;
    readonly nodeId: string;
    readonly publicKeyJwk: Ed25519PublicJwk;
  }[];
  readonly subject?: string;
  readonly admin?: { readonly token: string; readonly auth?: 'token' | 'iam' };
  readonly timeoutMs?: number;
  readonly envelopeTtlSeconds?: number;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => Date;
}

/** Signed invocation input accepted by the gateway. */
export interface GatewayInvokeInput {
  readonly node: string;
  readonly capability: { readonly id: string; readonly version: string };
  readonly input: JsonValue;
  readonly idempotencyKey?: string;
}

/** Administrative operations against the configured local node. */
export interface AdminGateway {
  listGrants(limit?: number): Promise<unknown[]>;
  createGrant(input: {
    subject: string;
    capabilityId: string;
    scopes: readonly string[];
    expiresAt?: string;
  }): Promise<unknown>;
  revokeGrant(grantId: string): Promise<unknown>;
  listPeers(includeRevoked?: boolean): Promise<unknown[]>;
  upsertPeer(input: {
    nodeId: string;
    name: string;
    endpoint: string;
    publicKeyJwk: Ed25519PublicJwk;
    trustLevel: 'catalog' | 'invoke';
  }): Promise<unknown>;
  revokePeer(nodeId: string): Promise<unknown>;
  listAudit(limit?: number): Promise<unknown[]>;
  publish(manifest: CapabilityManifest): Promise<unknown>;
  retire(capabilityId: string, version: string): Promise<unknown>;
  publishIm(channelId: string, peerNodeId: string): Promise<unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeEndpoint(endpoint: string): string {
  return endpoint.replace(/\/+$/, '');
}

function bounded(value: string, maxChars: number): string {
  const flattened = value.replace(/\s+/g, ' ').trim();
  return flattened.length <= maxChars ? flattened : `${flattened.slice(0, maxChars - 1)}…`;
}

function asJsonValue(value: unknown): JsonValue | undefined {
  if (value === undefined) return undefined;
  try {
    const serialized = JSON.stringify(value);
    if (typeof serialized !== 'string') return undefined;
    return JSON.parse(serialized) as JsonValue;
  } catch {
    return undefined;
  }
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return 50;
  return Math.min(Math.max(Math.floor(limit), 1), 200);
}

/** Pull one array field out of a node response. */
function arrayField(body: unknown, field: string): unknown[] {
  if (isRecord(body) && Array.isArray(body[field])) return body[field] as unknown[];
  if (Array.isArray(body)) return body;
  throw new DshError('INTERNAL_ERROR', `node response has no "${field}" array`);
}

/** Pull one object field out of a node response. */
function recordField(body: unknown, field: string): unknown {
  if (isRecord(body) && isRecord(body[field])) return body[field];
  if (isRecord(body)) return body;
  throw new DshError('INTERNAL_ERROR', `node response has no "${field}" object`);
}

/**
 * Outbound gateway over real node HTTP and the signed invocation SDK.
 * Peer catalogs are verified against the pinned node key before any entry is
 * exposed; the local node is optional and exists for admin/panel operations.
 */
export class CommonsGateway {
  private readonly identityValue: NodeIdentity;
  private readonly subjectValue: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly envelopeTtlSeconds: number | undefined;
  private readonly now: (() => Date) | undefined;
  private readonly nodesValue: readonly GatewayNode[];
  private readonly localNode: { readonly alias: string; readonly endpoint: string } | undefined;
  private readonly adminToken: string | undefined;
  private readonly adminAuth: 'token' | 'iam' | undefined;
  private readonly clients = new Map<string, DshClient>();
  private readonly adminGateway: AdminGateway | undefined;

  constructor(options: GatewayOptions) {
    this.identityValue = options.identity;
    this.subjectValue = subjectFor({ subject: options.subject }, options.identity);
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.envelopeTtlSeconds = options.envelopeTtlSeconds;
    this.now = options.now;
    this.localNode = options.node;
    this.adminToken = options.admin?.token;
    this.adminAuth = options.admin?.auth;

    const nodes: GatewayNode[] = [];
    if (options.node !== undefined) {
      nodes.push({
        alias: options.node.alias,
        kind: 'local',
        endpoint: normalizeEndpoint(options.node.endpoint),
        nodeId: options.identity.nodeId,
      });
    }
    for (const peer of options.peers) {
      nodes.push({
        alias: peer.alias,
        kind: 'peer',
        endpoint: normalizeEndpoint(peer.endpoint),
        nodeId: peer.nodeId,
        publicKeyJwk: peer.publicKeyJwk,
      });
    }
    const aliases = new Set<string>();
    for (const node of nodes) {
      if (aliases.has(node.alias)) {
        throw new CommonsPluginError(
          'COMMONS_PLUGIN_CONFIG_INVALID',
          `duplicate node alias "${node.alias}"`,
        );
      }
      aliases.add(node.alias);
    }
    this.nodesValue = nodes;

    this.adminGateway =
      options.node === undefined || this.adminToken === undefined
        ? undefined
        : {
            listGrants: async (limit) =>
              arrayField(
                await this.adminRequest('GET', `/v1/grants?limit=${clampLimit(limit)}`),
                'grants',
              ),
            createGrant: async (input) =>
              recordField(
                await this.adminRequest('POST', '/v1/grants', {
                  subject: input.subject,
                  capabilityId: input.capabilityId,
                  scopes: [...input.scopes],
                  ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }),
                }),
                'grant',
              ),
            revokeGrant: async (grantId) =>
              recordField(
                await this.adminRequest('DELETE', `/v1/grants/${encodeURIComponent(grantId)}`),
                'grant',
              ),
            listPeers: async (includeRevoked = false) =>
              arrayField(
                await this.adminRequest('GET', `/v1/peers?includeRevoked=${includeRevoked}`),
                'peers',
              ),
            upsertPeer: async (input) =>
              recordField(
                await this.adminRequest('POST', '/v1/peers', {
                  nodeId: input.nodeId,
                  name: input.name,
                  endpoint: input.endpoint,
                  publicKeyJwk: input.publicKeyJwk,
                  trustLevel: input.trustLevel,
                }),
                'peer',
              ),
            revokePeer: async (nodeId) =>
              recordField(
                await this.adminRequest('DELETE', `/v1/peers/${encodeURIComponent(nodeId)}`),
                'peer',
              ),
            listAudit: async (limit) =>
              arrayField(
                await this.adminRequest('GET', `/v1/audit/invocations?limit=${clampLimit(limit)}`),
                'invocations',
              ),
            publish: async (manifest) =>
              recordField(
                await this.adminRequest('POST', '/v1/catalog/capabilities', manifest),
                'capability',
              ),
            retire: async (capabilityId, version) =>
              recordField(
                await this.adminRequest(
                  'DELETE',
                  `/v1/catalog/capabilities/${encodeURIComponent(capabilityId)}/${encodeURIComponent(version)}`,
                ),
                'capability',
              ),
            publishIm: async (channelId, peerNodeId) =>
              this.adminRequest(
                'POST',
                `/v1/im/channels/${encodeURIComponent(channelId)}/publish`,
                { peerNodeId },
              ),
          };
  }

  get identity(): NodeIdentity {
    return this.identityValue;
  }

  get subject(): string {
    return this.subjectValue;
  }

  nodes(): readonly GatewayNode[] {
    return [...this.nodesValue];
  }

  node(alias: string): GatewayNode | undefined {
    return this.nodesValue.find((candidate) => candidate.alias === alias);
  }

  /** Admin operations; present exactly when the local node and token exist. */
  get admin(): AdminGateway | undefined {
    return this.adminGateway;
  }

  async descriptor(alias: string): Promise<NodeDescriptor> {
    const node = this.requireNode(alias);
    let descriptor: NodeDescriptor;
    try {
      descriptor = await this.clientFor(node).getDescriptor();
    } catch (error) {
      throw this.mapClientFailure(error, node, 'descriptor');
    }
    if (descriptor.nodeId !== node.nodeId) {
      throw new DshError(
        'CATALOG_SIGNATURE_INVALID',
        `node "${node.alias}" descriptor identifies another node than the configured nodeId`,
      );
    }
    return descriptor;
  }

  /**
   * Per-node health. A failing node is reported as offline with the stable
   * error code; this method never rejects so the panel can always render.
   */
  async status(): Promise<GatewayNodeStatus[]> {
    return Promise.all(
      this.nodesValue.map(async (node): Promise<GatewayNodeStatus> => {
        try {
          const descriptor = await this.descriptor(node.alias);
          return {
            alias: node.alias,
            kind: node.kind,
            endpoint: node.endpoint,
            nodeId: descriptor.nodeId,
            name: descriptor.name,
            online: true,
          };
        } catch (error) {
          return {
            alias: node.alias,
            kind: node.kind,
            endpoint: node.endpoint,
            nodeId: node.nodeId,
            online: false,
            error: this.describeFailure(error),
          };
        }
      }),
    );
  }

  async catalog(alias: string): Promise<CatalogSnapshot> {
    const node = this.requireNode(alias);
    let verification: CatalogVerification;
    try {
      verification = await this.clientFor(node).fetchCatalog({
        nodeId: node.nodeId,
        endpoint: node.endpoint,
        publicKeyJwk: this.publicKeyFor(node),
      });
    } catch (error) {
      throw this.mapClientFailure(error, node, 'catalog');
    }
    return {
      node: {
        alias: node.alias,
        kind: node.kind,
        endpoint: node.endpoint,
        nodeId: node.nodeId,
      },
      entries: verification.entries,
      dropped: verification.dropped,
    };
  }

  async manifest(
    alias: string,
    capabilityId: string,
    version: string,
  ): Promise<CapabilityManifest> {
    const node = this.requireNode(alias);
    const body = await this.fetchJson(
      node,
      'GET',
      `/v1/catalog/capabilities/${encodeURIComponent(capabilityId)}/${encodeURIComponent(version)}`,
    );
    const rawManifest = isRecord(body) ? body['manifest'] : undefined;
    const parsed = capabilityManifestSchema.safeParse(rawManifest);
    if (!parsed.success) {
      throw new DshError(
        'PEER_UNREACHABLE',
        `node "${node.alias}" returned an invalid capability manifest for ${capabilityId}@${version}`,
      );
    }
    return parsed.data;
  }

  async invoke(input: GatewayInvokeInput): Promise<InvokeResult> {
    const node = this.requireNode(input.node);
    if (node.kind === 'local') {
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_LOCAL_NOT_INVOCABLE',
        `node "${node.alias}" is the local node; a node cannot invoke its own capabilities`,
      );
    }
    // Scopes come from the verified manifest so the model can never widen them.
    const manifest = await this.manifest(node.alias, input.capability.id, input.capability.version);
    return this.clientFor(node).invoke({
      capability: input.capability,
      subject: this.subjectValue,
      scopes: scopesFor(manifest),
      input: input.input,
      ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
    });
  }

  private requireNode(alias: string): GatewayNode {
    const node = this.node(alias);
    if (node === undefined) {
      throw new CommonsPluginError('COMMONS_PLUGIN_UNKNOWN_NODE', `unknown node alias "${alias}"`, {
        configuredNodes: this.nodesValue.map((candidate) => candidate.alias),
      });
    }
    return node;
  }

  private publicKeyFor(node: GatewayNode): Ed25519PublicJwk {
    if (node.kind === 'local') return this.identityValue.publicKeyJwk;
    if (node.publicKeyJwk !== undefined) return node.publicKeyJwk;
    throw new CommonsPluginError(
      'COMMONS_PLUGIN_CONFIG_INVALID',
      `peer "${node.alias}" has no pinned public key`,
    );
  }

  private clientFor(node: GatewayNode): DshClient {
    let client = this.clients.get(node.alias);
    if (client === undefined) {
      client = new DshClient({
        nodeId: this.identityValue.nodeId,
        privateKeyJwk: this.identityValue.privateKeyJwk,
        audience: { nodeId: node.nodeId, endpoint: node.endpoint },
        timeoutMs: this.timeoutMs,
        ...(this.envelopeTtlSeconds === undefined
          ? {}
          : { envelopeTtlSeconds: this.envelopeTtlSeconds }),
        fetchImpl: this.fetchImpl,
        ...(this.now === undefined ? {} : { now: this.now }),
      });
      this.clients.set(node.alias, client);
    }
    return client;
  }

  /** Map a failure thrown by the SDK client while talking to one node. */
  private mapClientFailure(error: unknown, node: GatewayNode, what: string): Error {
    if (error instanceof DshError || error instanceof CommonsPluginError) return error;
    if (error instanceof Error && error.name === 'ZodError') {
      return new DshError(
        what === 'catalog' ? 'CATALOG_SIGNATURE_INVALID' : 'PEER_UNREACHABLE',
        `node "${node.alias}" returned an invalid ${what}`,
      );
    }
    const message = error instanceof Error ? error.message : String(error);
    return new DshError(
      'PEER_UNREACHABLE',
      `node "${node.alias}" returned an unusable ${what}: ${bounded(message, 200)}`,
    );
  }

  private describeFailure(error: unknown): string {
    if (error instanceof DshError || error instanceof CommonsPluginError) {
      return `${error.code}: ${bounded(error.message, MAX_STATUS_ERROR_CHARS)}`;
    }
    const message = error instanceof Error ? error.message : 'unexpected plugin failure';
    return `INTERNAL_ERROR: ${bounded(message, MAX_STATUS_ERROR_CHARS)}`;
  }

  private async adminRequest(method: string, path: string, body?: unknown): Promise<unknown> {
    const node = this.localNode;
    const token = this.adminToken;
    if (node === undefined || token === undefined) {
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_ADMIN_DISABLED',
        'admin operations require a local node and an admin token',
      );
    }
    const target: GatewayNode = {
      alias: node.alias,
      kind: 'local',
      endpoint: normalizeEndpoint(node.endpoint),
      nodeId: this.identityValue.nodeId,
    };
    const headers: Record<string, string> =
      this.adminAuth === 'iam'
        ? { authorization: `Bearer ${token}` }
        : { [ADMIN_TOKEN_HEADER]: token };
    if (body !== undefined) headers['content-type'] = 'application/json';
    return this.fetchJson(target, method, path, {
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  /** One JSON request against a node; protocol error codes survive unchanged. */
  private async fetchJson(
    node: GatewayNode,
    method: string,
    path: string,
    init: { headers?: Record<string, string>; body?: string } = {},
  ): Promise<unknown> {
    const url = `${node.endpoint}${path}`;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        redirect: 'error',
        ...(init.body === undefined ? {} : { body: init.body }),
        headers: { accept: 'application/json', ...init.headers },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new DshError('PEER_UNREACHABLE', `could not reach node "${node.alias}" at ${url}`);
    }

    let text: string;
    try {
      text = await response.text();
    } catch {
      throw new DshError('PEER_UNREACHABLE', `node "${node.alias}" did not return a body`);
    }
    let body: unknown;
    if (text.length > 0) {
      try {
        body = JSON.parse(text) as unknown;
      } catch {
        if (response.ok) {
          throw new DshError('PEER_UNREACHABLE', `node "${node.alias}" returned invalid JSON`);
        }
      }
    }

    if (!response.ok) throw this.httpFailure(node, response.status, body);
    return body;
  }

  private httpFailure(node: GatewayNode, status: number, body: unknown): DshError {
    const errorRecord = isRecord(body) && isRecord(body['error']) ? body['error'] : undefined;
    const code = errorRecord?.['code'];
    const message =
      typeof errorRecord?.['message'] === 'string'
        ? bounded(errorRecord['message'], 500)
        : `node "${node.alias}" responded with HTTP ${status}`;
    if (isErrorCode(code)) {
      const details = asJsonValue(errorRecord?.['details']);
      return new DshError(code, message, details);
    }
    return new DshError(status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST', message, { status });
  }
}

/** Re-export the verified entry shape for consumers of the gateway module. */
export type { VerifiedCatalogEntry };
