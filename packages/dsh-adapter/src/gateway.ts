import {
  capabilityManifestSchema,
  DshError,
  isErrorCode,
  nodeDescriptorSchema,
  nodeIdFromPublicKey,
  nodeRootAdminClaimSchema,
  nodeRootAdminPath,
  nodeRootAdminStatusSchema,
  nodeRootCredentialSchema,
  nodeSettingsPath,
  nodeSettingsResponseSchema,
  WELL_KNOWN_PATH,
  type CapabilityManifest,
  type CatalogVerification,
  type Ed25519PublicJwk,
  type ErrorCode,
  type JsonValue,
  type NodeDescriptor,
  type NodeRootAdminClaim,
  type NodeRootAdminStatus,
  type NodeSettingsPayload,
  type NodeSettingsResponse,
  type VerifiedCatalogEntry,
} from '@dsh-commons/protocol';
import {
  communityAdminMemberSchema,
  communityAdminMembersSchema,
  communityAdminSpacesPath,
  communityAdminSpacesSchema,
  communityPackageBootstrapPath,
  communityPackageBootstrapResultSchema,
  isCommunityOrigin,
  type CommunityAdminMember,
  type CommunityAdminMembers,
  type CommunityAdminSearch,
  type CommunityAdminSpaces,
  type communityPackageBootstrapSchema,
} from '@dsh-commons/protocol/community';
import { DshClient, type InvokeResult } from '@dsh-commons/sdk';
import type { z } from 'zod';
import type { NodeIdentity } from './config.js';
import { CommonsPluginError } from './errors.js';
import { scopesFor, subjectFor } from './policy.js';
import type { CatalogSnapshot } from './render.js';

/** Header carrying the node operator token on admin requests. */
const ADMIN_TOKEN_HEADER = 'x-dsh-admin-token';
const MAX_STATUS_ERROR_CHARS = 240;
const DEFAULT_TIMEOUT_MS = 15_000;
const DESCRIPTOR_MAX_BYTES = 64 * 1024;
const ROOT_STATUS_MAX_BYTES = 4 * 1024;
const NODE_SETTINGS_MAX_BYTES = 8 * 1024;
const COMMUNITY_ADMIN_MAX_BYTES = 64 * 1024;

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

/** Administrative operations against one configured node. */
export interface AdminGateway {
  readNodeSettings(nodeId: string): Promise<NodeSettingsResponse>;
  writeNodeSettings(input: NodeSettingsPayload): Promise<NodeSettingsResponse>;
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
  bootstrapCommunityPackage(
    input: ReturnType<typeof communityPackageBootstrapSchema.parse>,
  ): Promise<{ packageId: string }>;
  listCommunitySpaces(search: CommunityAdminSearch): Promise<CommunityAdminSpaces>;
  listCommunityMembers(
    communityId: string,
    search: CommunityAdminSearch,
  ): Promise<CommunityAdminMembers>;
  grantCommunityOperator(communityId: string, accountId: string): Promise<CommunityAdminMember>;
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

/** One JSON request against a node; protocol error codes survive unchanged. */
async function fetchNodeJson(
  node: Pick<GatewayNode, 'alias' | 'endpoint'>,
  transport: Pick<GatewayOptions, 'fetchImpl' | 'timeoutMs'>,
  method: string,
  path: string,
  init: {
    headers?: Record<string, string>;
    body?: string;
    cache?: 'no-store';
    maxResponseBytes?: number;
  } = {},
): Promise<unknown> {
  const url = `${node.endpoint}${path}`;
  let response: Response;
  try {
    const fetchImpl = transport.fetchImpl ?? fetch;
    response = await fetchImpl(url, {
      method,
      redirect: 'error',
      ...(init.body === undefined ? {} : { body: init.body }),
      ...(init.cache === undefined ? {} : { cache: init.cache }),
      headers: { accept: 'application/json', ...init.headers },
      signal: AbortSignal.timeout(transport.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch {
    throw new DshError('PEER_UNREACHABLE', `could not reach node "${node.alias}" at ${url}`);
  }

  let text: string;
  try {
    text = await readNodeText(response, init.maxResponseBytes);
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

  if (!response.ok) throw httpFailure(node.alias, response.status, body);
  return body;
}

async function readNodeText(response: Response, maxBytes?: number): Promise<string> {
  if (maxBytes === undefined) return response.text();
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size).toString('utf8');
      size += value.length;
      if (size > maxBytes) throw new Error('Node response is too large');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function httpFailure(alias: string, status: number, body: unknown): DshError {
  const errorRecord = isRecord(body) && isRecord(body['error']) ? body['error'] : undefined;
  const code = errorRecord?.['code'];
  const message =
    typeof errorRecord?.['message'] === 'string'
      ? bounded(errorRecord['message'], 500)
      : `node "${alias}" responded with HTTP ${status}`;
  if (isErrorCode(code)) {
    const details = asJsonValue(errorRecord?.['details']);
    return new DshError(code, message, details);
  }
  return new DshError(status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST', message, { status });
}

function nodeEndpoint(endpoint: string): URL {
  const url = URL.parse(endpoint);
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    /[?#\\]/.test(endpoint)
  ) {
    throw new DshError('BAD_REQUEST', 'Enter the node’s HTTP or HTTPS address and try again.');
  }
  return url;
}

function requireSecureRootEndpoint(url: URL): void {
  if (!isCommunityOrigin(url.origin)) {
    throw new DshError(
      'PEER_OUTBOUND_DENIED',
      'Use an HTTPS node address or an address on this computer before sending a root administrator credential.',
    );
  }
}

type NodeTransportOptions = Pick<GatewayOptions, 'fetchImpl' | 'timeoutMs'>;

/** Read the public identity of a node before saving it in the DSH profile. */
export async function getNodeDescriptor(
  endpoint: string,
  options: NodeTransportOptions = {},
): Promise<NodeDescriptor> {
  const target = {
    alias: 'selected node',
    endpoint: normalizeEndpoint(nodeEndpoint(endpoint).href),
  };
  const unavailable = () =>
    new DshError(
      'PEER_UNREACHABLE',
      'Could not read the node identity. Check the address and ask the node operator whether it is running.',
    );
  const response = await fetchNodeJson(target, options, 'GET', WELL_KNOWN_PATH, {
    cache: 'no-store',
    maxResponseBytes: DESCRIPTOR_MAX_BYTES,
  }).catch(() => {
    throw unavailable();
  });
  const descriptor = nodeDescriptorSchema.safeParse(response);
  if (!descriptor.success) throw unavailable();
  if (nodeIdFromPublicKey(descriptor.data.publicKey) !== descriptor.data.nodeId) {
    throw new DshError(
      'CATALOG_SIGNATURE_INVALID',
      'The address returned an inconsistent node identity. Ask the node operator to check its address and signing key.',
    );
  }
  return descriptor.data;
}

function rootError(code: ErrorCode): DshError {
  const messages: Partial<Record<ErrorCode, string>> = {
    AUDIENCE_MISMATCH:
      'The address is serving a different node. Verify the address in Node Management and select the intended node.',
    BAD_REQUEST:
      'The setup credential could not be read. Copy the complete credential and try again.',
    FORBIDDEN:
      'The node denied the request. Ask its operator to check the root administrator setup.',
    NODE_ROOT_ALREADY_CLAIMED:
      'This node already has a root administrator. Ask its operator who manages this node.',
    NODE_ROOT_CLAIM_UNAVAILABLE:
      'Root administrator setup is unavailable. Ask the node operator to check its configuration.',
    NOT_FOUND:
      'This node does not offer root administrator setup. Ask its operator to update the node service.',
    PEER_UNREACHABLE: 'Could not contact the node. Check the node address and try again.',
    UNAUTHENTICATED:
      'The setup credential was rejected. Copy the current credential from the node container log and try again.',
  };
  return new DshError(
    code,
    messages[code] ??
      'Could not check root administrator access. Ask the node operator to check the service and try again.',
  );
}

function nodeAdminErrorCode(error: unknown): ErrorCode {
  let code: ErrorCode = error instanceof DshError ? error.code : 'INTERNAL_ERROR';
  const details = error instanceof DshError ? error.details : undefined;
  if (code === 'BAD_REQUEST' && isRecord(details)) {
    if (details['status'] === 404 || details['status'] === 405) code = 'NOT_FOUND';
    if (details['status'] === 401) code = 'UNAUTHENTICATED';
    if (details['status'] === 403) code = 'FORBIDDEN';
  }
  return code;
}

function nodeSettingsError(error: unknown): Error {
  return error instanceof CommonsPluginError
    ? error
    : nodeSettingsFailure(nodeAdminErrorCode(error));
}

function nodeSettingsFailure(code: ErrorCode): DshError {
  const messages: Partial<Record<ErrorCode, string>> = {
    AUDIENCE_MISMATCH:
      'The node changed. Return to Node Management, verify the address and select the intended node.',
    BAD_REQUEST:
      'The node rejected the settings. Check the node name and numeric limits, then try again.',
    FORBIDDEN:
      'The node denied access to its settings. Ask its administrator to check the credential and permissions.',
    NODE_SETTINGS_CONFLICT:
      'The node settings changed while this form was open. Reload the settings and review the current values before saving.',
    NOT_FOUND:
      'The node does not offer settings management. Ask its administrator to upgrade the node service.',
    PEER_OUTBOUND_DENIED:
      'Use an HTTPS node address or an address on this computer before sending a root administrator credential.',
    PEER_UNREACHABLE: 'Could not contact the node. Check its address and try again.',
    UNAUTHENTICATED:
      'The node rejected the administrator credential. Ask its administrator to check the credential and try again.',
  };
  return new DshError(
    code,
    messages[code] ??
      'Could not manage the node settings. Ask the node administrator to check the service and try again.',
  );
}

const COMMUNITY_ADMIN_UNCONFIRMED =
  'The node could not confirm the community operator request. Reopen the community and try again.';

function communityAdminError(error: unknown): Error {
  if (error instanceof CommonsPluginError) return error;
  const code = nodeAdminErrorCode(error);
  const messages: Partial<Record<ErrorCode, string>> = {
    BAD_REQUEST:
      'The request is invalid. Reopen the community and check the search before retrying.',
    IM_INVALID_INPUT:
      'The request is invalid. Reopen the community and check the search before retrying.',
    IM_NOT_FOUND: 'The community member list changed. Search again and select a current member.',
    IM_CONFLICT:
      'The node cannot grant operating permissions in this community. Ask the node administrator to check that its service package is active.',
    NOT_FOUND:
      'This node does not offer community operator grants. Ask the node administrator to check that the community service is enabled and the node is up to date.',
    IM_FEATURE_UNAVAILABLE:
      'This node does not offer community operator grants. Ask the node administrator to check that the community service is enabled and the node is up to date.',
    FORBIDDEN:
      'The node denied administrator access. Ask the node administrator to check your credential and permissions.',
    UNAUTHENTICATED:
      'The node denied administrator access. Ask the node administrator to check your credential and permissions.',
    PEER_UNREACHABLE: 'Could not contact the node. Check its address and try again.',
  };
  return new DshError(code, messages[code] ?? COMMUNITY_ADMIN_UNCONFIRMED);
}

function communityAdminQuery({ q, cursor }: CommunityAdminSearch): string {
  const query = new URLSearchParams();
  if (q) query.set('q', q);
  if (cursor) query.set('cursor', cursor);
  return query.size === 0 ? '' : '?' + query.toString();
}

/** Claim or check root access using only the selected node's address. */
export function createRootAdminGateway(options: NodeTransportOptions & { endpoint: string }): {
  status(credential?: string): Promise<NodeRootAdminStatus>;
  claim(input: NodeRootAdminClaim): Promise<NodeRootAdminStatus>;
} {
  const url = nodeEndpoint(options.endpoint);
  const target = { alias: 'selected node', endpoint: normalizeEndpoint(url.href) };
  const request = async (
    method: 'GET' | 'POST',
    headers: Record<string, string>,
    body?: string,
  ): Promise<NodeRootAdminStatus> => {
    if (body !== undefined || headers[ADMIN_TOKEN_HEADER]) requireSecureRootEndpoint(url);
    const response = await fetchNodeJson(target, options, method, nodeRootAdminPath, {
      headers,
      body,
      cache: 'no-store',
      maxResponseBytes: ROOT_STATUS_MAX_BYTES,
    }).catch((error: unknown) => {
      // A node or reverse proxy could send the submitted credential back in an error response.
      let code: ErrorCode = error instanceof DshError ? error.code : 'INTERNAL_ERROR';
      const details = error instanceof DshError ? error.details : undefined;
      if (
        code === 'BAD_REQUEST' &&
        isRecord(details) &&
        (details['status'] === 404 || details['status'] === 405)
      )
        code = 'NOT_FOUND';
      throw rootError(code);
    });
    const status = nodeRootAdminStatusSchema.safeParse(response);
    if (!status.success)
      throw new DshError(
        'PEER_UNREACHABLE',
        'The node returned an unreadable root administrator status. Ask the node operator to check the service.',
      );
    return status.data;
  };
  return {
    status: async (credential) => {
      if (credential !== undefined && !nodeRootCredentialSchema.safeParse(credential).success) {
        throw new DshError(
          'BAD_REQUEST',
          'The saved root credential could not be read. Ask the DSH profile administrator to check credential storage.',
        );
      }
      const status = await request(
        'GET',
        credential === undefined ? {} : { [ADMIN_TOKEN_HEADER]: credential },
      );
      if (credential === undefined && status.administrator) throw rootError('PEER_UNREACHABLE');
      return status;
    },
    claim: async (input) => {
      const claim = nodeRootAdminClaimSchema.safeParse(input);
      if (!claim.success) throw rootError('BAD_REQUEST');
      const status = await request(
        'POST',
        { 'content-type': 'application/json' },
        JSON.stringify(claim.data),
      );
      if (status.nodeId !== claim.data.nodeId) throw rootError('AUDIENCE_MISMATCH');
      if (status.state !== 'claimed' || !status.administrator)
        throw rootError('NODE_ROOT_CLAIM_UNAVAILABLE');
      return status;
    },
  };
}

/** Create an admin client scoped to a single endpoint and its own credential. */
export function createAdminGateway(options: {
  readonly name: string;
  readonly endpoint: string;
  readonly auth: 'token' | 'iam';
  readonly token: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}): AdminGateway {
  const target = { alias: options.name, endpoint: normalizeEndpoint(options.endpoint) };
  const request = async (
    method: string,
    path: string,
    body?: unknown,
    maxResponseBytes?: number,
  ): Promise<unknown> => {
    if (!options.token) {
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_ADMIN_DISABLED',
        'Configure an admin credential for this node before managing it.',
      );
    }
    if (options.auth === 'token' && nodeRootCredentialSchema.safeParse(options.token).success) {
      requireSecureRootEndpoint(nodeEndpoint(options.endpoint));
    }
    const headers: Record<string, string> =
      options.auth === 'iam'
        ? { authorization: `Bearer ${options.token}` }
        : { [ADMIN_TOKEN_HEADER]: options.token };
    if (body !== undefined) headers['content-type'] = 'application/json';
    return fetchNodeJson(target, options, method, path, {
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(maxResponseBytes === undefined ? {} : { cache: 'no-store', maxResponseBytes }),
    });
  };
  const settings = async (
    nodeId: string,
    input?: NodeSettingsPayload,
  ): Promise<NodeSettingsResponse> => {
    // An upstream node or reverse proxy can echo secrets in its error body.
    const response = await request(
      input === undefined ? 'GET' : 'PUT',
      nodeSettingsPath,
      input,
      NODE_SETTINGS_MAX_BYTES,
    ).catch((error: unknown) => {
      throw nodeSettingsError(error);
    });
    const parsed = nodeSettingsResponseSchema.safeParse(response);
    if (!parsed.success)
      throw new DshError(
        'PEER_UNREACHABLE',
        'The node returned unreadable settings. Ask its administrator to check the service version.',
      );
    if (parsed.data.nodeId !== nodeId) throw nodeSettingsFailure('AUDIENCE_MISMATCH');
    return parsed.data;
  };
  const communityAdmin = async <T>(
    schema: z.ZodType<T>,
    method: 'GET' | 'PUT',
    path: string,
    input?: { accountId: string },
  ): Promise<T> => {
    const response = await request(method, path, input, COMMUNITY_ADMIN_MAX_BYTES).catch(
      (error: unknown) => {
        throw communityAdminError(error);
      },
    );
    const parsed = schema.safeParse(response);
    if (!parsed.success) throw new DshError('PEER_UNREACHABLE', COMMUNITY_ADMIN_UNCONFIRMED);
    return parsed.data;
  };
  const communityAdminSpace = (id: string) =>
    communityAdminSpacesPath + '/' + encodeURIComponent(id);
  return {
    readNodeSettings: (nodeId) => settings(nodeId),
    writeNodeSettings: (input) => settings(input.nodeId, input),
    bootstrapCommunityPackage: async (input) =>
      communityPackageBootstrapResultSchema.parse(
        await request('POST', communityPackageBootstrapPath, input),
      ),
    listCommunitySpaces: (search) =>
      communityAdmin(
        communityAdminSpacesSchema,
        'GET',
        communityAdminSpacesPath + communityAdminQuery(search),
      ),
    listCommunityMembers: (communityId, search) =>
      communityAdmin(
        communityAdminMembersSchema,
        'GET',
        communityAdminSpace(communityId) + '/members' + communityAdminQuery(search),
      ),
    grantCommunityOperator: async (communityId, accountId) => {
      const member = await communityAdmin(
        communityAdminMemberSchema,
        'PUT',
        communityAdminSpace(communityId) + '/operators',
        { accountId },
      );
      if (member.id !== accountId || !member.canManage)
        throw new DshError('PEER_UNREACHABLE', COMMUNITY_ADMIN_UNCONFIRMED);
      return member;
    },
    listGrants: async (limit) =>
      arrayField(await request('GET', `/v1/grants?limit=${clampLimit(limit)}`), 'grants'),
    createGrant: async (input) =>
      recordField(
        await request('POST', '/v1/grants', {
          subject: input.subject,
          capabilityId: input.capabilityId,
          scopes: [...input.scopes],
          ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }),
        }),
        'grant',
      ),
    revokeGrant: async (grantId) =>
      recordField(await request('DELETE', `/v1/grants/${encodeURIComponent(grantId)}`), 'grant'),
    listPeers: async (includeRevoked = false) =>
      arrayField(await request('GET', `/v1/peers?includeRevoked=${includeRevoked}`), 'peers'),
    upsertPeer: async (input) =>
      recordField(
        await request('POST', '/v1/peers', {
          nodeId: input.nodeId,
          name: input.name,
          endpoint: input.endpoint,
          publicKeyJwk: input.publicKeyJwk,
          trustLevel: input.trustLevel,
        }),
        'peer',
      ),
    revokePeer: async (nodeId) =>
      recordField(await request('DELETE', `/v1/peers/${encodeURIComponent(nodeId)}`), 'peer'),
    listAudit: async (limit) =>
      arrayField(
        await request('GET', `/v1/audit/invocations?limit=${clampLimit(limit)}`),
        'invocations',
      ),
    publish: async (manifest) =>
      recordField(await request('POST', '/v1/catalog/capabilities', manifest), 'capability'),
    retire: async (capabilityId, version) =>
      recordField(
        await request(
          'DELETE',
          `/v1/catalog/capabilities/${encodeURIComponent(capabilityId)}/${encodeURIComponent(version)}`,
        ),
        'capability',
      ),
    publishIm: async (channelId, peerNodeId) =>
      request('POST', `/v1/im/channels/${encodeURIComponent(channelId)}/publish`, { peerNodeId }),
  };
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
  private readonly clients = new Map<string, DshClient>();
  private readonly adminGateway: AdminGateway | undefined;

  constructor(options: GatewayOptions) {
    this.identityValue = options.identity;
    this.subjectValue = subjectFor({ subject: options.subject }, options.identity);
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.envelopeTtlSeconds = options.envelopeTtlSeconds;
    this.now = options.now;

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
      options.node && options.admin
        ? createAdminGateway({
            name: options.node.alias,
            endpoint: options.node.endpoint,
            auth: options.admin.auth ?? 'token',
            token: options.admin.token,
            timeoutMs: this.timeoutMs,
            fetchImpl: this.fetchImpl,
          })
        : undefined;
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
    const body = await fetchNodeJson(
      node,
      { fetchImpl: this.fetchImpl, timeoutMs: this.timeoutMs },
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
}

/** Re-export the verified entry shape for consumers of the gateway module. */
export type { VerifiedCatalogEntry };
