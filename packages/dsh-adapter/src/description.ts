import type { CapabilityManifest } from '@dsh-commons/protocol';
import { truncateText } from './render.js';

/** Description of the always-on catalog tool. */
export const CATALOG_TOOL_DESCRIPTION = [
  'List the DSH Commons nodes and capabilities this DSH can see.',
  'Read-only: this tool never invokes a capability.',
  'Capabilities become callable tools only after the user enables them in the',
  'Commons panel for the current session; use this tool to find the exact',
  'capability id, version, node alias, and required scopes.',
  'Pass an optional query string to filter by id, title, tag or node alias.',
].join(' ');

/** Inputs needed to describe one enabled capability tool. */
export interface CapabilityDescriptionInput {
  readonly manifest: CapabilityManifest;
  readonly nodeAlias: string;
  readonly nodeId: string;
  readonly mode: 'native' | 'wrapped';
  readonly droppedKeywords: readonly string[];
  /** Upper bound for the complete description; defaults to 600. */
  readonly maxChars?: number;
}

const DEFAULT_DESCRIPTION_CHARS = 600;
const MAX_DESCRIPTION_CHARS = 4000;
const MAX_MANIFEST_TEXT_CHARS = 360;
const MAX_TITLE_CHARS = 120;

/** Replace control characters (including newlines) with plain spaces. */
function stripControlCharacters(value: string): string {
  let output = '';
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    output += code < 0x20 || code === 0x7f ? ' ' : character;
  }
  return output;
}

/** Flatten remote text to one bounded single-line paragraph. */
function flatten(value: string, maxChars: number): string {
  const flattened = stripControlCharacters(value).replace(/\s+/g, ' ').trim();
  return flattened.length <= maxChars ? flattened : `${flattened.slice(0, maxChars - 1)}…`;
}

/**
 * Build the model-facing description of one enabled capability tool.
 * Manifest content is remote and untrusted: it is bounded, flattened to one
 * paragraph, and prefixed with explicit provenance.
 */
export function capabilityToolDescription(input: CapabilityDescriptionInput): string {
  const requested = input.maxChars ?? DEFAULT_DESCRIPTION_CHARS;
  const maxChars = Number.isFinite(requested)
    ? Math.min(Math.max(Math.floor(requested), 64), MAX_DESCRIPTION_CHARS)
    : DEFAULT_DESCRIPTION_CHARS;

  const { manifest } = input;
  const title = flatten(manifest.title, MAX_TITLE_CHARS);
  const description = flatten(manifest.description, MAX_MANIFEST_TEXT_CHARS);
  const scopes = manifest.requiredScopes.length === 0 ? 'none' : manifest.requiredScopes.join(', ');

  const parts: string[] = [];
  parts.push(
    `Capability "${title}" (${manifest.id}@${manifest.version}) on node ${input.nodeAlias} (${input.nodeId}).`,
  );
  if (description.length > 0) parts.push(description);
  parts.push(`Required scopes: ${scopes}.`);
  parts.push(
    input.mode === 'wrapped'
      ? 'Arguments: pass the capability input as the top-level "input" property (one JSON value).'
      : 'Arguments: pass the capability input fields directly.',
  );
  if (input.droppedKeywords.length > 0) {
    const dropped = [...new Set(input.droppedKeywords)].sort().join(', ');
    parts.push(
      `Input schema note: unsupported schema keywords were dropped (${dropped}); pass arguments the capability understands.`,
    );
  }

  return truncateText(parts.join(' '), maxChars);
}
