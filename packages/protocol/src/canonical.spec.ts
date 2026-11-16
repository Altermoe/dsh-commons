import { describe, expect, it } from 'vitest';
import { canonicalBytes, canonicalJson, constantTimeEqual, sha256Hex } from './canonical.ts';

describe('canonicalJson (RFC 8785)', () => {
  it('sorts object keys recursively', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(canonicalJson({ z: { d: 4, c: 3 }, a: [{ y: 2, x: 1 }] })).toBe(
      '{"a":[{"x":1,"y":2}],"z":{"c":3,"d":4}}',
    );
  });

  it('preserves array order', () => {
    expect(canonicalJson([3, 1, 2])).toBe('[3,1,2]');
  });

  it('emits the shortest round-trippable number representation', () => {
    expect(canonicalJson({ a: 1.0, b: 1e21, c: 4.5, d: -0 })).toBe(
      '{"a":1,"b":1e+21,"c":4.5,"d":0}',
    );
  });

  it('keeps non-ASCII characters as UTF-8 instead of escaping them', () => {
    expect(canonicalJson({ z: 'é' })).toBe('{"z":"é"}');
    expect(canonicalJson({ z: '能力' })).toBe('{"z":"能力"}');
  });

  it('is stable regardless of insertion order', () => {
    const first = canonicalJson({ beta: 2, alpha: 1, gamma: [1, 2] });
    const second = canonicalJson({ gamma: [1, 2], alpha: 1, beta: 2 });
    expect(first).toBe(second);
  });

  it('rejects values that have no JSON representation', () => {
    expect(() => canonicalJson(undefined)).toThrow(/undefined/);
    expect(() => canonicalJson(Number.NaN)).toThrow(/non-finite/);
    expect(() => canonicalJson(Number.POSITIVE_INFINITY)).toThrow(/non-finite/);
    expect(() => canonicalJson(() => undefined)).toThrow(/unsupported/);
  });

  it('encodes canonical bytes as UTF-8', () => {
    expect([...canonicalBytes({ a: 'é' })]).toEqual([...Buffer.from('{"a":"é"}', 'utf8')]);
  });
});

describe('sha256 helpers', () => {
  it('matches the FIPS 180-4 test vector', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('constantTimeEqual', () => {
  it('compares by value and length', () => {
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(constantTimeEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
  });
});
