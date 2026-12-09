/**
 * Wire shapes the panel reads from the Host routes. They describe what the
 * browser uses, not the full protocol: unknown fields are ignored, and every
 * remote string stays untrusted text.
 * @module
 */

import type { ImBootstrap } from './im/types.js';
import type { GuideStatus } from '../onboarding.js';

/** Interpolation values accepted by a bound translation function. */
export type TranslateParams = Record<string, string | number | boolean | undefined>;

/** A translation function bound to one locale namespace. */
export interface Translate {
  (key: string, params?: TranslateParams): string;
}

/** Normalized failure envelope: Host error codes pass through unchanged. */
export interface Failure {
  code: string;
  message: string;
  details?: unknown;
  status?: number;
}

/**
 * Minimal response shape shared by `fetch` and the in-memory preview transport.
 * Structural (rather than `Response`) so the browser half can be exercised
 * without a DOM, and so mock data never needs to enter the shipped bundle.
 */
export interface TransportResponse {
  ok: boolean;
  status: number;
  statusText: string;
  json(): Promise<unknown>;
}

/** One Host route call, possibly answered in memory by the preview. */
export type Transport = (
  path: string,
  init?: { method?: string; body?: string; blob?: Blob },
) => Promise<TransportResponse>;

/** Loading phase of one Host route call. */
export type Phase = 'idle' | 'loading' | 'ready' | 'error';

/** One Host route call: its phase plus the last data or failure. */
export interface RequestState<T> {
  phase: Phase;
  data: T | null;
  error: Failure | null;
}

/** Reachability of the local node or one pinned peer. */
export interface NodeHealth {
  alias: string;
  nodeId?: string;
  name?: string;
  endpoint?: string;
  online?: boolean;
  error?: string;
  local?: boolean;
}

export interface ManagedNode {
  id: string;
  revision: string;
  name: string;
  endpoint: string;
  auth: 'token' | 'iam';
}

/** Admin surface state: whether the route exists and whether a token is set. */
export interface AdminStatus {
  enabled?: boolean;
  tokenConfigured?: boolean;
  tokenSource?: string;
}

/** `GET api/dsh-commons/status` payload. */
export interface StatusPayload {
  version?: string;
  configured?: boolean;
  healthPending?: boolean;
  identity?: { nodeId?: string };
  subject?: string;
  node?: NodeHealth;
  peers?: NodeHealth[];
  admin?: AdminStatus;
  tools?: { catalog?: string };
  control?: { version: 1 };
  /**
   * Optional community-client bootstrap.
   *
   * Community-enabled Hosts provide this field after version negotiation.
   * When it is absent, the panel still displays the capability plane.
   */
  community?: ImBootstrap;
  communityError?: Failure;
  onboarding?: GuideStatus;
  error?: { code?: string; message?: string; details?: unknown };
}

/** Capability manifest as published by a node. */
export interface Manifest {
  id: string;
  version: string;
  title?: string;
  description?: string;
  provider?: { id?: string; kind?: string };
  requiredScopes?: string[];
  publishedAt?: string;
  input?: { schema?: unknown };
  tags?: string[];
}

/** One verified catalog entry. */
export interface CatalogEntry {
  manifest: Manifest;
  /** Source node alias filled when the panel loads that node's catalog. */
  nodeAlias?: string;
}

/** One entry dropped by signature or manifest verification. */
export interface DroppedEntry {
  id?: string;
  version?: string;
  signer?: string;
  reason?: string;
}

/** `POST api/dsh-commons/catalog` payload. */
export interface CatalogPayload {
  entries?: CatalogEntry[];
  dropped?: DroppedEntry[];
  manifest?: Manifest;
  toolName?: string;
}

/** One capability tool enabled in the current session. */
export interface ToolEntry {
  toolName: string;
  node?: string;
  capabilityId?: string;
  version?: string;
  title?: string;
}

/** `POST api/dsh-commons/tools` payload. */
export interface ToolsPayload {
  tools?: ToolEntry[];
  catalogTool?: string;
}

/** Successful invoke envelope returned by the Host. */
export interface InvokeSuccess {
  ok: true;
  /** Attempt count; the Host only reports it once the SDK retried. */
  attempts?: number;
  response?: { status?: number; requestId?: string; durationMs?: number; output?: unknown };
}

/** Failed invoke envelope returned by the Host. */
export interface InvokeFailure {
  ok: false;
  status?: number;
  attempts?: number;
  retryable?: boolean;
  error?: { code?: string; message?: string; details?: unknown };
}

/** `POST api/dsh-commons/invoke` payload. */
export type InvokeResult = InvokeSuccess | InvokeFailure;

/** Outcome of one invoke form submission. */
export interface InvokeOutcome {
  phase: Phase;
  result: InvokeResult | null;
  error: Failure | null;
}

/** `GET api/dsh-commons/secrets` payload; the token value never appears. */
export interface SecretsPayload {
  configured?: boolean;
  key?: string;
  source?: string;
  writable?: boolean;
}

/** One grant record. */
export interface GrantRecord {
  grantId?: string;
  subject?: string;
  capabilityId?: string;
  scopes?: string[];
  issuedAt?: string;
  expiresAt?: string;
  revokedAt?: string;
}

/** One trusted peer record. */
export interface PeerRecord {
  nodeId?: string;
  name?: string;
  endpoint?: string;
  trustLevel?: string;
  createdAt?: string;
  revokedAt?: string;
}

/** One audit record. */
export interface AuditRecord {
  requestId?: string;
  capabilityId?: string;
  capabilityVersion?: string;
  outcome?: string;
  decision?: string;
  durationMs?: number;
  createdAt?: string;
}

/** `POST api/dsh-commons/admin` payload. */
export interface AdminPayload {
  grants?: GrantRecord[];
  peers?: PeerRecord[];
  invocations?: AuditRecord[];
  peer?: { nodeId?: string };
  grant?: { grantId?: string };
  capability?: { id?: string; version?: string; status?: string };
}

/** Values one admin form collects before `build` runs. */
export type AdminFormState = Record<string, string | undefined>;
