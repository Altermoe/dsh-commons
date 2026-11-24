import type { DroppedCatalogEntry, VerifiedCatalogEntry } from '@dsh-commons/protocol';
import type { InvokeResult } from '@dsh-commons/sdk';
import type { ToolContent } from './dsh.js';

/** One verified catalog as the panel and the catalog tool see it. */
export interface CatalogSnapshot {
  readonly node: {
    readonly alias: string;
    readonly kind: 'local' | 'peer';
    readonly endpoint: string;
    readonly nodeId: string;
    readonly name?: string;
  };
  readonly entries: readonly VerifiedCatalogEntry[];
  readonly dropped: readonly DroppedCatalogEntry[];
  readonly generatedAt?: string;
}

/** Default upper bound of one model-facing rendering. */
const DEFAULT_MAX_CHARS = 6000;
const DEFAULT_MAX_ENTRIES = 100;
const MAX_TITLE_CHARS = 120;
const EMPTY_LIMIT_MARKER = '…';

function textContent(text: string): ToolContent {
  return [{ type: 'text', text }];
}

function normalizeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  const limit = Math.floor(value);
  return limit > 0 ? limit : 1;
}

function contentText(content: ToolContent): string {
  return content.map((block) => block.text).join('');
}

/** Render a bounded, lossless-JSON projection of an arbitrary value. */
function jsonText(value: unknown): string {
  try {
    const serialized = JSON.stringify(value, null, 2);
    return typeof serialized === 'string' ? serialized : 'null';
  } catch {
    return '"[unserializable value]"';
  }
}

function boundedLine(value: string, maxChars: number): string {
  const flattened = value.replace(/\s+/g, ' ').trim();
  if (flattened.length <= maxChars) return flattened;
  return `${flattened.slice(0, Math.max(0, maxChars - 1))}…`;
}

/**
 * Truncate text with an explicit marker naming the omitted size.
 *
 * The returned string is never longer than `maxChars`. When the limit is too
 * small to fit the marker, the text is cut without one rather than overrun.
 */
export function truncateText(text: string, maxChars: number): string {
  const limit = Math.floor(maxChars);
  if (!Number.isFinite(limit)) return text;
  if (limit <= 0) return '';
  if (text.length <= limit) return text;

  let shown = Math.max(0, limit - 1);
  for (;;) {
    const marker = `\n${EMPTY_LIMIT_MARKER}[truncated: ${text.length - shown} of ${text.length} chars omitted]`;
    if (shown + marker.length <= limit) return `${text.slice(0, shown)}${marker}`;
    shown -= shown + marker.length - limit;
    if (shown < 1) return EMPTY_LIMIT_MARKER.slice(0, limit);
  }
}

interface InvocationErrorShape {
  readonly code: string;
  readonly message: string;
  readonly details?: unknown;
}

/** Stable next-step hints for protocol and plugin-local error codes. */
const ERROR_HINTS: Readonly<Record<string, string>> = {
  BAD_REQUEST: 'fix the arguments and call the tool again',
  NOT_FOUND: 'refresh the catalog; the target may have moved or been retired',
  PROTOCOL_VERSION_UNSUPPORTED: 'upgrade the plugin or the target node',
  UNAUTHENTICATED: 'check the configured key and the target node admin token',
  SIGNATURE_INVALID: 'check that the peer public key in the configuration matches the node',
  UNKNOWN_ISSUER: 'register this DSH node as a trusted peer of the target node',
  AUDIENCE_MISMATCH: 'check that the configured peer alias points at the intended node',
  ENVELOPE_EXPIRED: 'check the local clock; the envelope lifetime is limited',
  ENVELOPE_NOT_YET_VALID: 'check the local clock against the target node',
  REPLAY_DETECTED: 'retry with a new request; an idempotency key changes the request hash',
  FORBIDDEN: 'ask the target node operator to review the access policy',
  NO_GRANT: 'ask the target node operator to create a grant for this subject and capability',
  GRANT_REVOKED: 'ask the target node operator to create a new grant',
  GRANT_EXPIRED: 'ask the target node operator to renew the grant',
  SCOPE_INSUFFICIENT: 'ask the target node operator to grant the missing scopes',
  PEER_TRUST_INSUFFICIENT: 'ask the target node operator to raise the peer trust level to invoke',
  CAPABILITY_NOT_FOUND: 'publish the capability on the target node or pick another one',
  CAPABILITY_RETIRED: 'pick a published capability version',
  CAPABILITY_VERSION_MISMATCH: 'check the available versions in the catalog',
  IDEMPOTENCY_CONFLICT: 'retry without the idempotency key or with a different input',
  PROVIDER_TIMEOUT: 'retry later or reduce the provider workload',
  PROVIDER_CANCELLED: 'retry later',
  PROVIDER_ERROR: 'check the target node provider logs',
  PEER_UNREACHABLE: 'check the peer endpoint and network; the node may be down',
  CATALOG_SIGNATURE_INVALID: 'check the peer public key and endpoint in the configuration',
  INTERNAL_ERROR: 'retry once; if it persists, check the target node logs',
  COMMONS_PLUGIN_CONFIG_INVALID: 'fix the plugin configuration shown in the panel',
  COMMONS_PLUGIN_SETTINGS_CONFLICT: 'reload the settings before saving changes',
  COMMONS_PLUGIN_SETTINGS_UNAVAILABLE:
    'check whether the DSH profile and plugin entry are writable',
  COMMONS_PLUGIN_NOT_CONFIGURED: 'choose a signing key in Commons settings to use capability tools',
  COMMONS_PLUGIN_KEY_UNAVAILABLE: 'check identity.keyFile, DSH_KEY_FILE or DSH_PRIVATE_KEY_JWK',
  COMMONS_PLUGIN_ADMIN_DISABLED: 'enable admin and configure the admin token credential',
  COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE: 'provide the admin token through the environment',
  COMMONS_PLUGIN_UNKNOWN_NODE: 'check the node alias in the configuration',
  COMMONS_PLUGIN_LOCAL_NOT_INVOCABLE: 'invoke a peer node instead of the local node',
  COMMONS_PLUGIN_SESSION_NOT_LIVE: 'open the target session before enabling a capability tool',
  COMMONS_PLUGIN_TOOL_UNKNOWN: 'refresh the enabled tool list for the session',
  COMMONS_PLUGIN_PANEL_UNAVAILABLE: 'use a Web profile, or use the catalog tool without the panel',
};

/** Short next-step hint for a known protocol or local error code. */
export function hintForCode(code: string): string | undefined {
  return ERROR_HINTS[code];
}

function errorText(error: InvocationErrorShape): string {
  const lines = [`code: ${boundedLine(String(error.code), 80)}`];
  lines.push(`message: ${boundedLine(String(error.message), 1000)}`);
  const hint = hintForCode(error.code);
  if (hint !== undefined) lines.push(`hint: ${hint}`);
  if (error.details !== undefined) lines.push(`details: ${jsonText(error.details)}`);
  return lines.join('\n');
}

/** Bounded rendering of one invocation result for the model. */
export function renderInvocationResult(
  result: InvokeResult,
  maxChars = DEFAULT_MAX_CHARS,
): ToolContent {
  const limit = normalizeLimit(maxChars, DEFAULT_MAX_CHARS);
  if (result.ok) {
    const { response } = result;
    const lines = [
      `Invocation succeeded (HTTP ${result.status}, attempt ${result.attempts}, ${response.durationMs} ms).`,
      `requestId: ${response.requestId}`,
      `capability: ${response.capability.id}@${response.capability.version}`,
      `provider: ${response.providerId}`,
      'output:',
      jsonText(response.output),
    ];
    return textContent(truncateText(lines.join('\n'), limit));
  }

  const header = `Invocation failed (HTTP ${result.status}, attempt ${result.attempts}).`;
  return textContent(truncateText(`${header}\n${errorText(result.error)}`, limit));
}

/** Bounded rendering of a normalized invocation failure for the model. */
export function renderInvocationError(
  error: { readonly code: string; readonly message: string; readonly details?: unknown },
  maxChars = DEFAULT_MAX_CHARS,
): ToolContent {
  const limit = normalizeLimit(maxChars, DEFAULT_MAX_CHARS);
  return textContent(truncateText(`Invocation failed.\n${errorText(error)}`, limit));
}

function matchesQuery(entry: VerifiedCatalogEntry, query: string): boolean {
  const { manifest } = entry;
  const haystack = [
    manifest.id,
    manifest.version,
    manifest.title,
    manifest.description,
    manifest.provider.id,
    manifest.provider.kind,
    ...manifest.tags,
    ...manifest.requiredScopes,
  ]
    .join('\n')
    .toLowerCase();
  return haystack.includes(query);
}

function droppedSummary(dropped: readonly DroppedCatalogEntry[]): string {
  const counts = new Map<string, number>();
  for (const entry of dropped) counts.set(entry.reason, (counts.get(entry.reason) ?? 0) + 1);
  return [...counts.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([reason, count]) => `${reason}×${count}`)
    .join(', ');
}

/** Bounded catalog rendering for the catalog tool. */
export function renderCatalog(
  snapshots: readonly CatalogSnapshot[],
  options: {
    readonly maxEntries?: number;
    readonly maxChars?: number;
    readonly query?: string;
  } = {},
): ToolContent {
  const limit = normalizeLimit(options.maxChars, DEFAULT_MAX_CHARS);
  const maxEntries = Math.max(0, Math.floor(options.maxEntries ?? DEFAULT_MAX_ENTRIES));
  const rawQuery = options.query?.trim().toLowerCase();
  const query = rawQuery !== undefined && rawQuery.length > 0 ? rawQuery : undefined;

  if (snapshots.length === 0) {
    return textContent('No DSH Commons nodes are configured. Configure a node or a peer first.');
  }

  const filtered = snapshots.map((snapshot) => ({
    snapshot,
    entries:
      query === undefined
        ? [...snapshot.entries]
        : snapshot.entries.filter((entry) => matchesQuery(entry, query)),
  }));
  const matchedCount = filtered.reduce((total, item) => total + item.entries.length, 0);
  const droppedCount = snapshots.reduce((total, snapshot) => total + snapshot.dropped.length, 0);

  const lines: string[] = [];
  lines.push(
    [
      `${snapshots.length} node${snapshots.length === 1 ? '' : 's'}`,
      `${matchedCount} capabilit${matchedCount === 1 ? 'y' : 'ies'}${
        query === undefined ? '' : ` matching "${boundedLine(query, 80)}"`
      }`,
      ...(droppedCount === 0 ? [] : [`${droppedCount} dropped entries`]),
    ].join(', ') + '.',
  );

  let shown = 0;
  let omitted = 0;
  for (const { snapshot, entries } of filtered) {
    if (shown >= maxEntries && entries.length > 0) {
      omitted += entries.length;
      continue;
    }
    const { node } = snapshot;
    const identity = node.name === undefined ? node.nodeId : `${node.name} ${node.nodeId}`;
    lines.push('');
    lines.push(`node ${node.alias} (${node.kind}) ${identity} at ${node.endpoint}`);
    if (snapshot.generatedAt !== undefined) lines.push(`  generated: ${snapshot.generatedAt}`);

    for (const entry of entries) {
      if (shown >= maxEntries) {
        omitted += 1;
        continue;
      }
      const { manifest } = entry;
      const scopes =
        manifest.requiredScopes.length === 0 ? 'none' : manifest.requiredScopes.join(', ');
      lines.push(
        `  - ${manifest.id}@${manifest.version} — ${boundedLine(manifest.title, MAX_TITLE_CHARS)} ` +
          `[provider: ${manifest.provider.kind}, scopes: ${scopes}]`,
      );
      shown += 1;
    }

    if (snapshot.dropped.length > 0) {
      lines.push(
        `  dropped ${snapshot.dropped.length} entries: ${droppedSummary(snapshot.dropped)}`,
      );
    }
  }

  if (omitted > 0) {
    lines.push('');
    lines.push(
      `… ${omitted} more capabilit${omitted === 1 ? 'y' : 'ies'} not shown; narrow the query to see them.`,
    );
  }
  if (matchedCount === 0) {
    lines.push('');
    lines.push(
      query === undefined
        ? 'No published capabilities are visible on these nodes.'
        : `No capability matches "${boundedLine(query, 80)}".`,
    );
  }

  return textContent(truncateText(lines.join('\n'), limit));
}

/** Convenience helper for tool implementations that need the plain text. */
export function renderCatalogText(
  snapshots: readonly CatalogSnapshot[],
  options: {
    readonly maxEntries?: number;
    readonly maxChars?: number;
    readonly query?: string;
  } = {},
): string {
  return contentText(renderCatalog(snapshots, options));
}
