import {
  DshError,
  type CapabilityManifest,
  type VerifiedCatalogEntry,
} from '@dsh-commons/protocol';
import type { InvokeResult } from '@dsh-commons/sdk';
import { describe, expect, it } from 'vitest';
import { CommonsPluginError } from './errors.js';
import { capabilityToolName } from './names.js';
import type { CatalogSnapshot } from './render.js';
import {
  createCapabilityTool,
  createCatalogTool,
  type CapabilityInvoker,
  type CatalogSource,
} from './tool.js';

const manifestFor = (overrides: Partial<CapabilityManifest> = {}): CapabilityManifest => ({
  schemaVersion: 'dsh.manifest/1',
  id: 'echo.echo',
  version: '1.0.0',
  title: 'Echo capability',
  description: 'Echoes the supplied input back to the caller.',
  provider: { id: 'echo', kind: 'local' },
  requiredScopes: ['echo.read'],
  input: {
    mediaType: 'application/json',
    schema: {
      type: 'object',
      properties: { message: { type: 'string' } },
      required: ['message'],
      additionalProperties: false,
    },
  },
  output: { mediaType: 'application/json' },
  tags: ['test'],
  publishedAt: '2026-11-16T00:00:00.000Z',
  ...overrides,
});

const entryFor = (manifest: CapabilityManifest): VerifiedCatalogEntry => ({
  manifest,
  raw: manifest as unknown as VerifiedCatalogEntry['raw'],
  signer: 'dsh:peer',
  signature: 'x'.repeat(32),
});

const snapshotFor = (
  alias: string,
  kind: 'local' | 'peer',
  manifests: CapabilityManifest[],
): CatalogSnapshot => ({
  node: { alias, kind, endpoint: `http://${alias}.test`, nodeId: `dsh:${alias}` },
  entries: manifests.map(entryFor),
  dropped: [],
});

const successResult = (output: unknown = { echo: { hello: 'world' } }): InvokeResult => ({
  ok: true,
  status: 200,
  attempts: 1,
  response: {
    requestId: 'req-1',
    capability: { id: 'echo.echo', version: '1.0.0' },
    providerId: 'echo',
    status: 'succeeded',
    output: output as never,
    durationMs: 5,
  },
});

const failureResult = (): InvokeResult => ({
  ok: false,
  status: 403,
  attempts: 1,
  retryable: false,
  error: { code: 'NO_GRANT', message: 'no grant for this subject' },
});

const textOf = (value: unknown): string => {
  expect(value).toBeTypeOf('object');
  return ((value as { text?: unknown }).text as string) ?? '';
};

const signal = (): AbortSignal => new AbortController().signal;

const outputContent = (
  definition: {
    readonly output: {
      render(args: unknown, value: unknown): readonly { readonly text: string }[];
    };
  },
  value: unknown,
): string =>
  definition.output
    .render({}, value)
    .map((block) => block.text)
    .join('');

describe('createCatalogTool', () => {
  function sourceWith(
    catalogs: Record<string, CatalogSnapshot | Error>,
  ): CatalogSource & { aliases: string[] } {
    const aliases: string[] = [];
    return {
      aliases,
      nodes() {
        return Object.keys(catalogs).map((alias) => ({
          alias,
          kind: alias === 'local' ? ('local' as const) : ('peer' as const),
        }));
      },
      async catalog(alias: string) {
        aliases.push(alias);
        const value = catalogs[alias];
        if (value instanceof Error) throw value;
        if (value === undefined) throw new Error(`no catalog for ${alias}`);
        return value;
      },
    };
  }

  it('builds a read-only tool named commons_catalog', () => {
    const tool = createCatalogTool(sourceWith({}));
    expect(tool.name).toBe('commons_catalog');
    expect(tool.description).toContain('Read-only');
    expect(tool.parameters).toMatchObject({
      type: 'object',
      properties: { query: { type: 'string' } },
      additionalProperties: false,
    });
    expect(tool.output.schema).toMatchObject({ type: 'object', required: ['text'] });
  });

  it('renders every visible capability through the source', async () => {
    const source = sourceWith({
      local: snapshotFor('local', 'local', [manifestFor({ id: 'local.echo', title: 'Local' })]),
      peer: snapshotFor('peer', 'peer', [manifestFor()]),
    });
    const tool = createCatalogTool(source);
    const value = await tool.execute({}, { signal: signal() });
    const text = textOf(value);
    expect(source.aliases).toEqual(['local', 'peer']);
    expect(text).toContain('local.echo@1.0.0');
    expect(text).toContain('echo.echo@1.0.0');
    expect(text).toContain('node peer');
    expect(outputContent(tool, value)).toBe(text);
  });

  it('applies the query argument and ignores non-string queries', async () => {
    const source = sourceWith({
      peer: snapshotFor('peer', 'peer', [
        manifestFor({ id: 'echo.echo', title: 'Echo' }),
        manifestFor({ id: 'calendar.list', title: 'Calendar', tags: ['time'] }),
      ]),
    });
    const tool = createCatalogTool(source);
    const filtered = textOf(await tool.execute({ query: 'calendar' }, { signal: signal() }));
    expect(filtered).toContain('calendar.list@1.0.0');
    expect(filtered).not.toContain('echo.echo@1.0.0');

    const unfiltered = textOf(await tool.execute({ query: 42 }, { signal: signal() }));
    expect(unfiltered).toContain('echo.echo@1.0.0');
  });

  it('keeps working when one node is unavailable', async () => {
    const source = sourceWith({
      local: new DshError('PEER_UNREACHABLE', 'connection refused'),
      peer: snapshotFor('peer', 'peer', [manifestFor()]),
    });
    const tool = createCatalogTool(source);
    const text = textOf(await tool.execute({}, { signal: signal() }));
    expect(text).toContain('echo.echo@1.0.0');
    expect(text).toContain('Unavailable nodes:');
    expect(text).toContain('PEER_UNREACHABLE');
    expect(text).toContain('connection refused');
  });

  it('bounds entries and characters from the options', async () => {
    const source = sourceWith({
      peer: snapshotFor('peer', 'peer', [
        manifestFor({ id: 'a.one' }),
        manifestFor({ id: 'b.two' }),
        manifestFor({ id: 'c.three' }),
      ]),
    });
    const boundedEntries = createCatalogTool(source, { maxEntries: 1 });
    const text = textOf(await boundedEntries.execute({}, { signal: signal() }));
    expect(text).toContain('a.one@1.0.0');
    expect(text).not.toContain('b.two@1.0.0');
    expect(text).toContain('more capabilit');

    const boundedChars = createCatalogTool(source, { maxChars: 160 });
    const shortText = textOf(await boundedChars.execute({}, { signal: signal() }));
    expect(shortText.length).toBeLessThanOrEqual(160);
  });
});

describe('createCapabilityTool', () => {
  function invokerHarness(): {
    invoke: CapabilityInvoker;
    calls: {
      capability: { id: string; version: string };
      input: unknown;
      idempotencyKey?: string;
    }[];
  } {
    const calls: {
      capability: { id: string; version: string };
      input: unknown;
      idempotencyKey?: string;
    }[] = [];
    return {
      calls,
      invoke: async (input) => {
        calls.push({ capability: input.capability, input: input.input });
        return successResult(input.input);
      },
    };
  }

  it('projects a native object schema and passes model arguments straight through', async () => {
    const harness = invokerHarness();
    const tool = createCapabilityTool({
      manifest: manifestFor(),
      nodeAlias: 'peer',
      nodeId: 'dsh:peer-node',
      invoke: harness.invoke,
    });
    expect(tool.name).toBe(capabilityToolName({ nodeAlias: 'peer', capabilityId: 'echo.echo' }));
    expect(tool.parameters).toMatchObject({ type: 'object', required: ['message'] });
    expect(tool.parameters['properties']).toHaveProperty('message');
    expect(tool.parameters['properties']).not.toHaveProperty('input');
    expect(tool.description).toContain('echo.echo@1.0.0');
    expect(tool.description).toContain('node peer (dsh:peer-node)');
    expect(tool.description).toContain('Required scopes: echo.read');

    const value = await tool.execute({ message: 'hello' }, { signal: signal() });
    expect(harness.calls).toEqual([
      { capability: { id: 'echo.echo', version: '1.0.0' }, input: { message: 'hello' } },
    ]);
    expect(textOf(value)).toContain('Invocation succeeded');
    expect(textOf(value)).toContain('"message": "hello"');
    expect(outputContent(tool, value)).toBe(textOf(value));
  });

  it('wraps a scalar schema behind the input property', async () => {
    const harness = invokerHarness();
    const tool = createCapabilityTool({
      manifest: manifestFor({
        input: { mediaType: 'application/json', schema: { type: 'string' } },
      }),
      nodeAlias: 'peer',
      nodeId: 'dsh:peer-node',
      invoke: harness.invoke,
    });
    expect(tool.parameters['required']).toEqual(['input']);
    expect(tool.parameters['properties']).toHaveProperty('input');
    expect(tool.description).toContain('top-level "input" property');

    await tool.execute({ input: 'plain text' }, { signal: signal() });
    expect(harness.calls[0]?.input).toBe('plain text');
  });

  it('renders protocol failures with codes and hints instead of throwing', async () => {
    const tool = createCapabilityTool({
      manifest: manifestFor(),
      nodeAlias: 'peer',
      nodeId: 'dsh:peer-node',
      invoke: async () => failureResult(),
    });
    const text = textOf(await tool.execute({ message: 'hi' }, { signal: signal() }));
    expect(text).toContain('NO_GRANT');
    expect(text).toContain('hint:');
  });

  it('keeps local gateway failures as stable codes', async () => {
    const tool = createCapabilityTool({
      manifest: manifestFor(),
      nodeAlias: 'peer',
      nodeId: 'dsh:peer-node',
      invoke: async () => {
        throw new CommonsPluginError('COMMONS_PLUGIN_UNKNOWN_NODE', 'unknown node alias "peer"');
      },
    });
    const text = textOf(await tool.execute({ message: 'hi' }, { signal: signal() }));
    expect(text).toContain('COMMONS_PLUGIN_UNKNOWN_NODE');
    expect(text).toContain('check the node alias');
  });

  it('does not invoke when the call was already cancelled', async () => {
    const harness = invokerHarness();
    const tool = createCapabilityTool({
      manifest: manifestFor(),
      nodeAlias: 'peer',
      nodeId: 'dsh:peer-node',
      invoke: harness.invoke,
    });
    const controller = new AbortController();
    controller.abort();
    const text = textOf(await tool.execute({ message: 'hi' }, { signal: controller.signal }));
    expect(text).toContain('cancelled before dispatch');
    expect(harness.calls).toEqual([]);
  });

  it('bounds rendered failures by maxChars', async () => {
    const tool = createCapabilityTool({
      manifest: manifestFor(),
      nodeAlias: 'peer',
      nodeId: 'dsh:peer-node',
      invoke: async () => ({
        ok: false,
        status: 502,
        attempts: 1,
        retryable: false,
        error: { code: 'PROVIDER_ERROR', message: 'p'.repeat(4000) },
      }),
      maxChars: 200,
    });
    const text = textOf(await tool.execute({ message: 'hi' }, { signal: signal() }));
    expect(text.length).toBeLessThanOrEqual(200);
    expect(text).toContain('truncated');
  });
});
