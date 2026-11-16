import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PROTOCOL_VERSION,
  canonicalJson,
  capabilityManifestSchema,
  isProtocolCompatible,
  sha256Hex,
  type CapabilityManifest,
} from '@dsh-commons/protocol';

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures', name), 'utf8'));
}

describe('manifest contract', () => {
  it('accepts the canonical fixture', () => {
    const parsed = capabilityManifestSchema.parse(fixture('valid-manifest.json'));
    expect(parsed.id).toBe('echo.echo');
    expect(parsed.requiredScopes).toEqual(['echo.read']);
    expect(Object.keys(parsed).sort()).toEqual([
      'description',
      'id',
      'input',
      'output',
      'provider',
      'publishedAt',
      'requiredScopes',
      'schemaVersion',
      'tags',
      'title',
      'version',
    ]);
  });

  it('rejects the missing-field fixture and names the missing path', () => {
    const result = capabilityManifestSchema.safeParse(fixture('missing-field.json'));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path.join('.'))).toContain('provider');
    }
  });

  it('parses the incompatible fixture but rejects it for this protocol version', () => {
    const manifest = capabilityManifestSchema.parse(fixture('version-incompatible.json'));
    expect(manifest.compatibility?.minProtocol).toBe('dsh.envelope/9');
    expect(isProtocolCompatible(manifest, PROTOCOL_VERSION)).toBe(false);
  });

  it('tolerates unknown fields without changing the signed bytes contract', () => {
    const raw = fixture('valid-manifest.json') as Record<string, unknown>;
    const extended = { ...raw, unknownExtension: { nested: true } };
    expect(capabilityManifestSchema.safeParse(extended).success).toBe(true);
    expect(canonicalJson(extended)).not.toBe(canonicalJson(raw));
  });

  it('hashes manifests deterministically regardless of key order', () => {
    const raw = fixture('valid-manifest.json') as CapabilityManifest;
    const reordered = Object.fromEntries(
      Object.entries(raw).reverse(),
    ) as unknown as CapabilityManifest;
    expect(sha256Hex(canonicalJson(raw))).toBe(sha256Hex(canonicalJson(reordered)));
  });
});
