import type { CapabilityManifest, JsonValue } from '@dsh-commons/protocol';
import type { InvokeResult } from '@dsh-commons/sdk';
import { CATALOG_TOOL_DESCRIPTION, capabilityToolDescription } from './description.js';
import type { ToolContent, ToolDefinitionLike } from './dsh.js';
import { capabilityToolName } from './names.js';
import {
  renderCatalog,
  renderInvocationError,
  renderInvocationResult,
  truncateText,
} from './render.js';
import type { CatalogSnapshot } from './render.js';
import { projectParameters } from './schema.js';

/** Default model-facing output bound, matching `limits.maxOutputChars`. */
const DEFAULT_MAX_CHARS = 6000;
const DEFAULT_MAX_ENTRIES = 100;
const DEFAULT_MANIFEST_DESCRIPTION_CHARS = 600;

/**
 * Canonical output contract shared by both tools: the executed value is the
 * bounded text the model reads. Declared as a strict object so the harness can
 * enforce it without knowing capability-specific shapes.
 */
const TEXT_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    text: { type: 'string', description: 'Bounded model-facing rendering of the result.' },
  },
  required: ['text'],
  additionalProperties: false,
};

/** Minimal gateway surface the catalog tool needs. */
export interface CatalogSource {
  nodes(): readonly { readonly alias: string; readonly kind: 'local' | 'peer' }[];
  catalog(alias: string): Promise<CatalogSnapshot>;
}

/** Minimal gateway surface one capability tool needs. */
export interface CapabilityInvoker {
  (input: {
    readonly capability: { readonly id: string; readonly version: string };
    readonly input: JsonValue;
    readonly idempotencyKey?: string;
  }): Promise<InvokeResult>;
}

function textContent(text: string): ToolContent {
  return [{ type: 'text', text }];
}

function contentText(content: ToolContent): string {
  return content.map((block) => block.text).join('');
}

function readText(value: unknown): string {
  if (typeof value === 'object' && value !== null && 'text' in value) {
    const text = (value as { text?: unknown }).text;
    if (typeof text === 'string') return text;
  }
  return '';
}

/** Stable `CODE: message` text for a catalog node failure. */
function describeCatalogFailure(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const record = error as { code?: unknown; message?: unknown };
    if (typeof record.code === 'string') {
      const message = typeof record.message === 'string' ? record.message.replace(/\s+/g, ' ') : '';
      const text = `${record.code}: ${message}`;
      return text.length <= 240 ? text : `${text.slice(0, 239)}…`;
    }
    if (typeof record.message === 'string') return record.message;
  }
  return 'unavailable';
}

function readQuery(args: Record<string, unknown>): string | undefined {
  const value = args['query'];
  if (typeof value !== 'string') return undefined;
  const query = value.trim();
  return query.length === 0 ? undefined : query;
}

/** Build the always-on read-only catalog tool. */
export function createCatalogTool(
  source: CatalogSource,
  options?: { readonly maxEntries?: number; readonly maxChars?: number },
): ToolDefinitionLike {
  const maxEntries = options?.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxChars = options?.maxChars ?? DEFAULT_MAX_CHARS;

  return {
    name: 'commons_catalog',
    description: CATALOG_TOOL_DESCRIPTION,
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Optional case-insensitive filter on capability id, title, tag, scope or node alias.',
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: TEXT_OUTPUT_SCHEMA,
      render: (_args, value) => textContent(readText(value)),
    },
    async execute(args: Record<string, unknown>): Promise<unknown> {
      const query = readQuery(args);
      const snapshots: CatalogSnapshot[] = [];
      const failures: string[] = [];

      for (const info of source.nodes()) {
        try {
          snapshots.push(await source.catalog(info.alias));
        } catch (error) {
          failures.push(`node ${info.alias} (${info.kind}): ${describeCatalogFailure(error)}`);
        }
      }

      const catalogText = contentText(
        renderCatalog(snapshots, {
          maxEntries,
          maxChars,
          ...(query === undefined ? {} : { query }),
        }),
      );
      if (failures.length === 0) return { text: catalogText };
      return {
        text: truncateText(
          `${catalogText}\n\nUnavailable nodes:\n${failures.join('\n')}`,
          maxChars,
        ),
      };
    },
  };
}

/** Extract the capability input from model arguments according to the projection mode. */
function capabilityInputOf(
  args: Record<string, unknown>,
  mode: 'native' | 'wrapped',
): JsonValue | undefined {
  if (mode === 'native') return args as JsonValue;
  const input = args['input'];
  return input as JsonValue | undefined;
}

/** Build one session-scoped capability tool from a verified manifest. */
export function createCapabilityTool(input: {
  readonly manifest: CapabilityManifest;
  readonly nodeAlias: string;
  readonly nodeId: string;
  readonly invoke: CapabilityInvoker;
  readonly maxChars?: number;
}): ToolDefinitionLike {
  const projection = projectParameters(input.manifest.input.schema);
  const maxChars = input.maxChars ?? DEFAULT_MAX_CHARS;

  return {
    name: capabilityToolName({
      nodeAlias: input.nodeAlias,
      capabilityId: input.manifest.id,
    }),
    description: capabilityToolDescription({
      manifest: input.manifest,
      nodeAlias: input.nodeAlias,
      nodeId: input.nodeId,
      mode: projection.mode,
      droppedKeywords: projection.droppedKeywords,
      maxChars: DEFAULT_MANIFEST_DESCRIPTION_CHARS,
    }),
    parameters: projection.parameters,
    output: {
      schema: TEXT_OUTPUT_SCHEMA,
      render: (_args, value) => textContent(readText(value)),
    },
    async execute(args: Record<string, unknown>, exec): Promise<unknown> {
      if (exec.signal.aborted) {
        return { text: 'Invocation not attempted: the tool call was cancelled before dispatch.' };
      }
      const capabilityInput = capabilityInputOf(args, projection.mode) ?? {};
      let result: InvokeResult;
      try {
        result = await input.invoke({
          capability: {
            id: input.manifest.id,
            version: input.manifest.version,
          },
          input: capabilityInput,
        });
      } catch (error) {
        // The gateway throws for local-only failures (configuration, manifest
        // lookup); keep the stable code and hint visible to the model.
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code?: unknown }).code)
            : 'INTERNAL_ERROR';
        const message = error instanceof Error ? error.message : 'invocation failed';
        return {
          text: contentText(renderInvocationError({ code, message }, maxChars)),
        };
      }
      return { text: contentText(renderInvocationResult(result, maxChars)) };
    },
  };
}
