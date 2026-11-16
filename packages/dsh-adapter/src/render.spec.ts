import type {
  CapabilityManifest,
  DroppedCatalogEntry,
  VerifiedCatalogEntry,
} from '@dsh-commons/protocol';
import type { InvokeResult } from '@dsh-commons/sdk';
import { describe, expect, it } from 'vitest';
import {
  hintForCode,
  renderCatalog,
  renderCatalogText,
  renderInvocationError,
  renderInvocationResult,
  truncateText,
  type CatalogSnapshot,
} from './render.js';

const manifestFor = (overrides: Partial<CapabilityManifest> = {}): CapabilityManifest => ({
  schemaVersion: 'dsh.manifest/1',
  id: 'echo.echo',
  version: '1.0.0',
  title: 'Echo capability',
  description: 'Echoes the supplied input back to the caller.',
  provider: { id: 'echo', kind: 'local' },
  requiredScopes: ['echo.read'],
  input: { mediaType: 'application/json' },
  output: { mediaType: 'application/json' },
  tags: ['test', 'utility'],
  publishedAt: '2026-11-16T00:00:00.000Z',
  ...overrides,
});

const entryFor = (manifest: CapabilityManifest): VerifiedCatalogEntry => ({
  manifest,
  raw: manifest as unknown as VerifiedCatalogEntry['raw'],
  signer: 'dsh:peer',
  signature: 'x'.repeat(32),
});

const droppedFor = (reason: DroppedCatalogEntry['reason']): DroppedCatalogEntry => ({
  id: 'bad.capability',
  version: '1.0.0',
  signer: 'dsh:peer',
  reason,
});

const snapshotFor = (
  overrides: Partial<CatalogSnapshot> = {},
  nodeOverrides: Partial<CatalogSnapshot['node']> = {},
): CatalogSnapshot => ({
  node: {
    alias: 'peer',
    kind: 'peer',
    endpoint: 'http://127.0.0.1:18082',
    nodeId: 'dsh:peer-node',
    name: 'node-b',
    ...nodeOverrides,
  },
  entries: [entryFor(manifestFor())],
  dropped: [],
  ...overrides,
});

const successResult = (): InvokeResult => ({
  ok: true,
  status: 200,
  attempts: 1,
  response: {
    requestId: 'req-1',
    capability: { id: 'echo.echo', version: '1.0.0' },
    providerId: 'echo',
    status: 'succeeded',
    output: { echo: { hello: 'world' } },
    durationMs: 12,
  },
});

const failureResult = (): InvokeResult => ({
  ok: false,
  status: 403,
  attempts: 1,
  retryable: false,
  error: {
    code: 'NO_GRANT',
    message: 'no grant for node:caller on echo.echo',
    details: { missingScopes: ['echo.read'] },
  },
});

const textOf = (content: readonly { readonly text: string }[]): string =>
  content.map((block) => block.text).join('');

describe('truncateText', () => {
  it('returns short text unchanged', () => {
    expect(truncateText('hello', 10)).toBe('hello');
    expect(truncateText('exactly-ten', 11)).toBe('exactly-ten');
  });

  it('truncates with a marker naming the omitted size', () => {
    const text = 'a'.repeat(200);
    const truncated = truncateText(text, 80);
    expect(truncated.length).toBeLessThanOrEqual(80);
    const match = /truncated: (\d+) of 200 chars omitted/.exec(truncated);
    expect(match).not.toBeNull();
    const omitted = Number(match?.[1]);
    const shown = truncated.split('\n…[')[0] ?? '';
    expect(shown.length + omitted).toBe(200);
  });

  it('stays within tiny limits', () => {
    for (const limit of [1, 2, 5, 10, 20, 40]) {
      const truncated = truncateText('b'.repeat(500), limit);
      expect(truncated.length, `limit ${limit}`).toBeLessThanOrEqual(limit);
    }
  });

  it('handles non-positive and non-finite limits', () => {
    expect(truncateText('text', 0)).toBe('');
    expect(truncateText('text', -5)).toBe('');
    expect(truncateText('text', Number.POSITIVE_INFINITY)).toBe('text');
  });

  it('keeps a single text block wrapper contract', () => {
    const content = renderInvocationError({ code: 'NO_GRANT', message: 'no grant' });
    expect(content).toHaveLength(1);
    expect(content[0]?.type).toBe('text');
  });
});

describe('renderInvocationResult', () => {
  it('renders a succeeded invocation with output', () => {
    const text = textOf(renderInvocationResult(successResult()));
    expect(text).toContain('Invocation succeeded');
    expect(text).toContain('HTTP 200');
    expect(text).toContain('req-1');
    expect(text).toContain('echo.echo@1.0.0');
    expect(text).toContain('provider: echo');
    expect(text).toContain('"hello": "world"');
  });

  it('renders a failed invocation with code, hint and details', () => {
    const text = textOf(renderInvocationResult(failureResult()));
    expect(text).toContain('Invocation failed (HTTP 403, attempt 1)');
    expect(text).toContain('code: NO_GRANT');
    expect(text).toContain('hint:');
    expect(text).toContain('grant');
    expect(text).toContain('missingScopes');
  });

  it('honours the output bound', () => {
    const text = textOf(renderInvocationResult(failureResult(), 120));
    expect(text.length).toBeLessThanOrEqual(120);
    expect(text).toContain('truncated');
  });
});

describe('renderInvocationError', () => {
  it('renders code, message and hint', () => {
    const text = textOf(
      renderInvocationError({ code: 'PEER_UNREACHABLE', message: 'could not reach node' }),
    );
    expect(text).toContain('code: PEER_UNREACHABLE');
    expect(text).toContain('message: could not reach node');
    expect(text).toContain('hint:');
  });

  it('omits details and hints when unavailable', () => {
    const text = textOf(renderInvocationError({ code: 'SOMETHING_NEW', message: 'unexpected' }));
    expect(text).not.toContain('details:');
    expect(text).not.toContain('hint:');
  });

  it('renders unserializable details without throwing', () => {
    const circular: Record<string, unknown> = {};
    circular['self'] = circular;
    const text = textOf(
      renderInvocationError({ code: 'PROVIDER_ERROR', message: 'bad', details: circular }),
    );
    expect(text).toContain('unserializable value');
  });

  it('bounds the error rendering', () => {
    const text = textOf(
      renderInvocationError({ code: 'PROVIDER_ERROR', message: 'm'.repeat(5000) }, 100),
    );
    expect(text.length).toBeLessThanOrEqual(100);
  });
});

describe('renderCatalog', () => {
  it('renders nodes and verified capabilities with scopes', () => {
    const text = textOf(renderCatalog([snapshotFor()]));
    expect(text).toContain('node peer (peer) node-b dsh:peer-node at http://127.0.0.1:18082');
    expect(text).toContain('echo.echo@1.0.0');
    expect(text).toContain('Echo capability');
    expect(text).toContain('[provider: local, scopes: echo.read]');
    expect(text).toContain('1 node');
    expect(text).toContain('1 capability');
  });

  it('renders the local node kind and missing name', () => {
    const local = snapshotFor({}, { alias: 'local', kind: 'local', nodeId: 'dsh:local' });
    delete (local.node as { name?: string }).name;
    const text = textOf(renderCatalog([local]));
    expect(text).toContain('node local (local) dsh:local');
  });

  it('reports dropped entries with reason counts', () => {
    const text = textOf(
      renderCatalog([
        snapshotFor({
          dropped: [droppedFor('signature_invalid'), droppedFor('signature_invalid')],
        }),
      ]),
    );
    expect(text).toContain('2 dropped entries');
    expect(text).toContain('dropped 2 entries: signature_invalid×2');
  });

  it('filters by query across id, title, tag or scope', () => {
    const snapshots = [
      snapshotFor({
        entries: [
          entryFor(manifestFor({ id: 'echo.echo', title: 'Echo', tags: ['utility'] })),
          entryFor(
            manifestFor({
              id: 'calendar.list',
              title: 'Calendar',
              tags: ['time'],
              requiredScopes: ['calendar.read'],
            }),
          ),
        ],
      }),
    ];
    expect(textOf(renderCatalog(snapshots, { query: 'calendar' }))).toContain('calendar.list');
    expect(textOf(renderCatalog(snapshots, { query: 'calendar' }))).not.toContain('echo.echo');
    expect(textOf(renderCatalog(snapshots, { query: 'utility' }))).toContain('echo.echo');
    expect(textOf(renderCatalog(snapshots, { query: 'time' }))).toContain('calendar.list');
    expect(textOf(renderCatalog(snapshots, { query: 'MISSING' }))).toContain(
      'No capability matches "missing"',
    );
  });

  it('renders the empty catalog states', () => {
    expect(textOf(renderCatalog([]))).toContain('No DSH Commons nodes are configured');
    const empty = snapshotFor({ entries: [] });
    expect(textOf(renderCatalog([empty]))).toContain('No published capabilities');
  });

  it('bounds entry count and reports omissions', () => {
    const snapshots = [
      snapshotFor({
        entries: [
          entryFor(manifestFor({ id: 'a.one' })),
          entryFor(manifestFor({ id: 'b.two' })),
          entryFor(manifestFor({ id: 'c.three' })),
        ],
      }),
    ];
    const text = textOf(renderCatalog(snapshots, { maxEntries: 2 }));
    expect(text).toContain('a.one@1.0.0');
    expect(text).toContain('b.two@1.0.0');
    expect(text).not.toContain('c.three@1.0.0');
    expect(text).toContain('… 1 more capability not shown');
  });

  it('bounds total characters', () => {
    const snapshot = snapshotFor({
      entries: Array.from({ length: 30 }, (_, index) =>
        entryFor(manifestFor({ id: `cap.${index}`, title: 'x'.repeat(120) })),
      ),
    });
    const text = textOf(renderCatalog([snapshot], { maxChars: 300 }));
    expect(text.length).toBeLessThanOrEqual(300);
    expect(text).toContain('truncated');
  });

  it('exposes a text helper', () => {
    expect(renderCatalogText([snapshotFor()])).toBe(textOf(renderCatalog([snapshotFor()])));
  });
});

describe('hintForCode', () => {
  it('covers protocol authorization codes', () => {
    expect(hintForCode('NO_GRANT')).toContain('grant');
    expect(hintForCode('PEER_UNREACHABLE')).toContain('endpoint');
    expect(hintForCode('REPLAY_DETECTED')).toContain('retry');
  });

  it('covers plugin local codes', () => {
    expect(hintForCode('COMMONS_PLUGIN_CONFIG_INVALID')).toContain('configuration');
    expect(hintForCode('COMMONS_PLUGIN_LOCAL_NOT_INVOCABLE')).toContain('peer');
    expect(hintForCode('COMMONS_PLUGIN_PANEL_UNAVAILABLE')).toContain('Web profile');
  });

  it('returns undefined for unknown codes', () => {
    expect(hintForCode('SOMETHING_NEW')).toBeUndefined();
    expect(hintForCode('')).toBeUndefined();
  });
});
