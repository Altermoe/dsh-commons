import { createHash } from 'node:crypto';

/** Model-facing name of the always-on read-only catalog tool. */
export const CATALOG_TOOL_NAME = 'commons_catalog';

/** DeepSeek function-name limit. */
export const MAX_TOOL_NAME_LENGTH = 64;

const INVALID_NAME_CHARS = /[^A-Za-z0-9_-]/g;
const HASH_LENGTH = 12;
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,32})?$/;

/**
 * Derive the model-facing tool name for one node-scoped capability.
 *
 * The node alias keeps capabilities from different nodes from colliding, and
 * the capability id is normalized to the DeepSeek function-name alphabet.
 * Whenever normalization is lossy (`a.b` and `a_b` would otherwise collapse)
 * or the result would exceed the length limit, a short identity hash is
 * appended so distinct capabilities never share a tool name.
 *
 * @param input.nodeAlias - configured node alias, already validated by config.
 * @param input.capabilityId - manifest capability id.
 * @returns a deterministic tool name of at most 64 characters.
 */
export function capabilityToolName(input: {
  readonly nodeAlias: string;
  readonly capabilityId: string;
}): string {
  const joined = `commons__${input.nodeAlias}__${input.capabilityId}`;
  const normalized = joined.replace(INVALID_NAME_CHARS, '_');
  if (normalized === joined && normalized.length <= MAX_TOOL_NAME_LENGTH) return normalized;
  const hash = createHash('sha256')
    .update(`${input.nodeAlias}\0${input.capabilityId}`)
    .digest('hex')
    .slice(0, HASH_LENGTH);
  const room = MAX_TOOL_NAME_LENGTH - HASH_LENGTH - 1;
  return `${normalized.slice(0, room)}_${hash}`;
}

/**
 * Parse a capability ref as used by config `autoEnable`
 * (`<alias>/<capabilityId>@<version>`).
 *
 * @returns the parsed ref, or undefined when the text is not a capability ref.
 */
export function parseCapabilityRef(
  ref: string,
): { alias: string; capabilityId: string; version: string } | undefined {
  const match = /^([a-z][a-z0-9-]{0,15})\/([a-z0-9][a-z0-9._-]{2,127})@([^@]+)$/.exec(ref);
  if (match === null) return undefined;
  const alias = match[1] as string;
  const capabilityId = match[2] as string;
  const version = match[3] as string;
  if (version.length > 48 || !VERSION_PATTERN.test(version)) return undefined;
  return { alias, capabilityId, version };
}
