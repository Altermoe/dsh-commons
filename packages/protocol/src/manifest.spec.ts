import { describe, expect, it } from 'vitest';
import {
  capabilityManifestSchema,
  formatCapabilityRef,
  isProtocolCompatible,
  type CapabilityManifest,
} from './manifest.ts';
import { PROTOCOL_VERSION } from './version.ts';

export function validManifest(overrides: Partial<CapabilityManifest> = {}): CapabilityManifest {
  return {
    schemaVersion: 'dsh.manifest/1',
    id: 'echo.echo',
    version: '1.0.0',
    title: 'Echo',
    description: 'Returns its input',
    provider: { id: 'echo', kind: 'local' },
    requiredScopes: ['echo.read'],
    input: { mediaType: 'application/json' },
    output: { mediaType: 'application/json' },
    tags: ['reference'],
    publishedAt: '2026-11-16T00:00:00.000Z',
    ...overrides,
  };
}

describe('capabilityManifestSchema', () => {
  it('accepts a complete manifest', () => {
    const parsed = capabilityManifestSchema.parse(validManifest());
    expect(parsed.id).toBe('echo.echo');
    expect(parsed.requiredScopes).toEqual(['echo.read']);
  });

  it('rejects invalid capability ids', () => {
    for (const id of ['Echo', 'a', '-echo', 'echo-', 'echo..echo', 'echo space']) {
      expect(capabilityManifestSchema.safeParse(validManifest({ id })).success).toBe(false);
    }
  });

  it('rejects non-semver versions', () => {
    for (const version of ['1', '1.0', 'v1.0.0', '1.0.0.0', '1.0.0-']) {
      expect(capabilityManifestSchema.safeParse(validManifest({ version })).success).toBe(false);
    }
  });

  it('accepts prerelease versions', () => {
    expect(
      capabilityManifestSchema.safeParse(validManifest({ version: '1.0.0-rc.1' })).success,
    ).toBe(true);
  });

  it('rejects missing required fields', () => {
    const { title: _title, ...rest } = validManifest();
    expect(capabilityManifestSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a non-JSON input media type', () => {
    expect(
      capabilityManifestSchema.safeParse(
        validManifest({ input: { mediaType: 'text/plain' as 'application/json' } }),
      ).success,
    ).toBe(false);
  });

  it('rejects malformed scopes', () => {
    expect(
      capabilityManifestSchema.safeParse(validManifest({ requiredScopes: ['Echo.Read'] })).success,
    ).toBe(false);
  });

  it('tolerates unknown fields (forward compatibility)', () => {
    const parsed = capabilityManifestSchema.parse({
      ...validManifest(),
      futureField: { any: 'value' },
    });
    expect(parsed).not.toHaveProperty('futureField');
  });

  it('is idempotent: parsing a parsed manifest yields the same value', () => {
    const once = capabilityManifestSchema.parse(validManifest());
    const twice = capabilityManifestSchema.parse(once);
    expect(twice).toEqual(once);
  });

  it('formats capability references', () => {
    expect(formatCapabilityRef('echo.echo', '1.0.0')).toBe('echo.echo@1.0.0');
  });
});

describe('isProtocolCompatible', () => {
  it('accepts the current protocol without a declared range', () => {
    expect(isProtocolCompatible({ compatibility: undefined }, PROTOCOL_VERSION)).toBe(true);
  });

  it('rejects unknown protocol versions even without a declared range', () => {
    expect(isProtocolCompatible({ compatibility: undefined }, 'dsh.envelope/2')).toBe(false);
  });

  it('honours the declared range', () => {
    expect(
      isProtocolCompatible(
        { compatibility: { minProtocol: 'dsh.envelope/1', maxProtocol: 'dsh.envelope/1' } },
        PROTOCOL_VERSION,
      ),
    ).toBe(true);
    expect(
      isProtocolCompatible({ compatibility: { minProtocol: 'dsh.envelope/2' } }, PROTOCOL_VERSION),
    ).toBe(false);
    expect(
      isProtocolCompatible(
        { compatibility: { minProtocol: 'dsh.envelope/0', maxProtocol: 'dsh.envelope/0' } },
        PROTOCOL_VERSION,
      ),
    ).toBe(false);
  });
});
