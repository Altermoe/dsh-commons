import { describe, expect, it } from 'vitest';
import {
  CATALOG_TOOL_NAME,
  MAX_TOOL_NAME_LENGTH,
  capabilityToolName,
  parseCapabilityRef,
} from './names.js';

const NAME_PATTERN = /^[A-Za-z0-9_-]+$/;
const HASH_SUFFIX = /_[0-9a-f]{12}$/;

describe('capabilityToolName', () => {
  it('derives a readable name for already-normalized inputs', () => {
    const name = capabilityToolName({ nodeAlias: 'peer', capabilityId: 'echo-echo' });
    expect(name).toBe('commons__peer__echo-echo');
    expect(name).not.toMatch(HASH_SUFFIX);
  });

  it('never exceeds the function-name limit and always uses the allowed alphabet', () => {
    const name = capabilityToolName({
      nodeAlias: 'abcdefghijklmnop',
      capabilityId: 'a'.repeat(128),
    });
    expect(name.length).toBeLessThanOrEqual(MAX_TOOL_NAME_LENGTH);
    expect(name).toMatch(NAME_PATTERN);
    expect(name).toMatch(HASH_SUFFIX);
  });

  it('normalizes lossy characters and disambiguates with a hash', () => {
    const dotted = capabilityToolName({ nodeAlias: 'peer', capabilityId: 'echo.echo' });
    const underscored = capabilityToolName({ nodeAlias: 'peer', capabilityId: 'echo_echo' });
    expect(dotted).toMatch(NAME_PATTERN);
    expect(dotted).toMatch(HASH_SUFFIX);
    expect(dotted).not.toBe(underscored);
    expect(dotted.length).toBeLessThanOrEqual(MAX_TOOL_NAME_LENGTH);
  });

  it('is deterministic and node-scoped', () => {
    const first = capabilityToolName({ nodeAlias: 'peer', capabilityId: 'echo.echo' });
    const second = capabilityToolName({ nodeAlias: 'peer', capabilityId: 'echo.echo' });
    const otherNode = capabilityToolName({ nodeAlias: 'other', capabilityId: 'echo.echo' });
    expect(first).toBe(second);
    expect(first).not.toBe(otherNode);
  });

  it('keeps long shared prefixes distinct', () => {
    const prefix = 'capability.' + 'x'.repeat(70);
    const first = capabilityToolName({ nodeAlias: 'peer', capabilityId: `${prefix}.one` });
    const second = capabilityToolName({ nodeAlias: 'peer', capabilityId: `${prefix}.two` });
    expect(first).not.toBe(second);
    expect(first.length).toBeLessThanOrEqual(MAX_TOOL_NAME_LENGTH);
    expect(second.length).toBeLessThanOrEqual(MAX_TOOL_NAME_LENGTH);
  });

  it('retains the documented catalog name', () => {
    expect(CATALOG_TOOL_NAME).toBe('commons_catalog');
    expect(CATALOG_TOOL_NAME).toMatch(NAME_PATTERN);
  });
});

describe('parseCapabilityRef', () => {
  it('parses a well-formed ref', () => {
    expect(parseCapabilityRef('peer/echo.echo@1.0.0')).toEqual({
      alias: 'peer',
      capabilityId: 'echo.echo',
      version: '1.0.0',
    });
  });

  it('accepts a one-letter node alias', () => {
    expect(parseCapabilityRef('b/echo.echo@1.0.0')).toEqual({
      alias: 'b',
      capabilityId: 'echo.echo',
      version: '1.0.0',
    });
  });

  it('rejects malformed refs', () => {
    for (const ref of [
      'peer/echo.echo',
      'Peer/echo.echo@1.0.0',
      'peer//@1.0.0',
      'peer/echo.echo@',
      'peer/echo.echo@1.0.0@2',
      'peer/echo.echo@1.0.0 ',
      `${'p'.repeat(17)}/echo.echo@1.0.0`,
    ]) {
      expect(parseCapabilityRef(ref), ref).toBeUndefined();
    }
  });

  it('rejects a version above the protocol limit', () => {
    expect(parseCapabilityRef(`peer/echo.echo@${'1'.repeat(49)}`)).toBeUndefined();
  });

  it('accepts prerelease versions', () => {
    expect(parseCapabilityRef('peer/echo.echo@1.2.3-rc.1')).toEqual({
      alias: 'peer',
      capabilityId: 'echo.echo',
      version: '1.2.3-rc.1',
    });
  });
});
