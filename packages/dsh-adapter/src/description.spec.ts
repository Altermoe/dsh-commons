import type { CapabilityManifest } from '@dsh-commons/protocol';
import { describe, expect, it } from 'vitest';
import {
  CATALOG_TOOL_DESCRIPTION,
  capabilityToolDescription,
  type CapabilityDescriptionInput,
} from './description.js';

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
  tags: ['test'],
  publishedAt: '2026-11-16T00:00:00.000Z',
  ...overrides,
});

const inputFor = (
  overrides: Partial<CapabilityDescriptionInput> = {},
): CapabilityDescriptionInput => ({
  manifest: manifestFor(),
  nodeAlias: 'peer',
  nodeId: 'dsh:peer-node',
  mode: 'native',
  droppedKeywords: [],
  ...overrides,
});

describe('capabilityToolDescription', () => {
  it('describes provenance, scopes and argument mode', () => {
    const description = capabilityToolDescription(inputFor());
    expect(description).toContain('Echo capability');
    expect(description).toContain('echo.echo@1.0.0');
    expect(description).toContain('node peer (dsh:peer-node)');
    expect(description).toContain('Required scopes: echo.read.');
    expect(description).toContain('pass the capability input fields directly');
    expect(description).toContain('Echoes the supplied input back to the caller.');
  });

  it('explains wrapped arguments and dropped schema keywords', () => {
    const description = capabilityToolDescription(
      inputFor({ mode: 'wrapped', droppedKeywords: ['$ref', 'format', '$ref'] }),
    );
    expect(description).toContain('top-level "input" property');
    expect(description).toContain('$ref, format');
    expect(description.match(/\$ref/g)).toHaveLength(1);
  });

  it('reports the absence of required scopes', () => {
    const description = capabilityToolDescription(
      inputFor({ manifest: manifestFor({ requiredScopes: [] }) }),
    );
    expect(description).toContain('Required scopes: none.');
  });

  it('flattens remote multi-line text and strips control characters', () => {
    const description = capabilityToolDescription(
      inputFor({
        manifest: manifestFor({
          title: 'Line\nbreak',
          description: 'first line\nsecond\tline\u0000with control',
        }),
      }),
    );
    expect(description).not.toContain('\n');
    expect(description).not.toContain('\t');
    expect(description).not.toContain('\u0000');
    expect(description).toContain('first line second line with control');
  });

  it('bounds the whole description with an explicit truncation marker', () => {
    const description = capabilityToolDescription(
      inputFor({
        manifest: manifestFor({ description: 'x'.repeat(2000) }),
        maxChars: 200,
      }),
    );
    expect(description.length).toBeLessThanOrEqual(200);
    expect(description).toMatch(/truncated: \d+ of \d+ chars omitted/);
  });

  it('defaults to 600 characters and clamps tiny limits to a usable minimum', () => {
    const long = capabilityToolDescription(
      inputFor({ manifest: manifestFor({ description: 'y'.repeat(5000) }) }),
    );
    expect(long.length).toBeLessThanOrEqual(600);

    const tiny = capabilityToolDescription(
      inputFor({ manifest: manifestFor({ description: 'y'.repeat(5000) }), maxChars: 10 }),
    );
    expect(tiny.length).toBeLessThanOrEqual(64);
  });

  it('ignores a non-finite bound by using the default', () => {
    const description = capabilityToolDescription(
      inputFor({ manifest: manifestFor({ description: 'z'.repeat(3000) }), maxChars: Number.NaN }),
    );
    expect(description.length).toBeLessThanOrEqual(600);
    expect(description.length).toBeGreaterThan(0);
  });
});

describe('CATALOG_TOOL_DESCRIPTION', () => {
  it('documents the read-only catalog tool and its query filter', () => {
    expect(CATALOG_TOOL_DESCRIPTION).toContain('Read-only');
    expect(CATALOG_TOOL_DESCRIPTION).toContain('query');
    expect(CATALOG_TOOL_DESCRIPTION.length).toBeGreaterThan(100);
  });
});
