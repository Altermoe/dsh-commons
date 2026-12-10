import { describe, expect, it } from 'vitest';
import { serverVersionAtLeast } from './node-features.ts';

describe('serverVersionAtLeast', () => {
  it.each([
    ['0.10.0', '0.9.0', true],
    ['0.9.0', '0.10.0', false],
    ['0.1.0', '0.1.0', true],
    ['0.1.0+main.123', '0.1.0', true],
    ['0.1.0-rc.1', '0.1.0', false],
    ['0.2.0-rc.1', '0.1.0', true],
    ['0.1.0-01', '0.1.0', false],
    ['unknown', '0.1.0', false],
    ['0.1.0', 'unknown', false],
  ])('compares installed %s against stable release %s', (current, required, expected) => {
    expect(serverVersionAtLeast(current, required)).toBe(expected);
  });
});
