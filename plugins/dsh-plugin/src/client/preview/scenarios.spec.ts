/**
 * Drag contract of the developer preview frame.
 *
 * The stage centres the frame with `margin:auto`, so a size change is split
 * across both edges and the grabbed edge would only travel half of the pointer's
 * distance. `outerSizeForEdge` inverts that layout: the drag feeds it the edge
 * position the pointer asks for and gets back the size that puts the edge
 * exactly there. These cases pin the inversion against the CSS layout model in
 * both regimes — centred while the frame fits, anchored once it outgrows the
 * stage (`margin:auto` resolves to 0) — so the pointer/edge 1:1 guarantee cannot
 * regress silently.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TARGET, PREVIEW_TARGETS, outerSizeForEdge, readTarget } from './scenarios.js';

/**
 * Layout model the stage produces for one axis: the centred frame's grabbed
 * edge sits halfway between the content origin and the far end of the content
 * box while the frame fits; once the frame is larger than the available extent
 * the auto margins collapse and the edge tracks the size 1:1.
 */
function edgeOf(outerSize: number, available: number): number {
  return outerSize <= available ? (available + outerSize) / 2 : outerSize;
}

/** Frame outer sizes exercised by the cases: bezel + a range of panel sizes. */
const OUTER_SIZES = [238, 304, 408, 500, 656, 800, 1096, 1218] as const;

/** Stage content extents: too small, narrow host column, desktop stage. */
const AVAILABLE_EXTENTS = [0, 238, 656, 1096] as const;

describe('preview frame drag layout inversion', () => {
  it('maps a centred frame’s edge back to its size', () => {
    // Default 390px panel plus the 18px bezel, in a 1096px stage content box.
    expect(outerSizeForEdge(752, 1096)).toBe(408);
    // Same centred regime, narrower frame: 700 = (1096 + 304) / 2.
    expect(outerSizeForEdge(700, 1096)).toBe(304);
  });

  it('returns the edge position itself once the frame outgrows the stage', () => {
    expect(outerSizeForEdge(1200, 1096)).toBe(1200);
    // The threshold is inclusive: at edge === available both regimes agree.
    expect(outerSizeForEdge(1096, 1096)).toBe(1096);
    expect(edgeOf(1096, 1096)).toBe(1096);
  });

  it('inverts the layout model across both regimes', () => {
    for (const available of AVAILABLE_EXTENTS) {
      for (const outerSize of OUTER_SIZES) {
        const edge = edgeOf(outerSize, available);
        expect(outerSizeForEdge(edge, available)).toBeCloseTo(outerSize, 6);
      }
    }
  });

  it('moves the grabbed edge exactly as far as the pointer', () => {
    const available = 1096;
    // Walk the pointer from the centred default frame across the overflow
    // threshold (outer size 1096) and on past the max width (1218).
    let edge = edgeOf(408, available);
    for (let step = 0; step < 900; step += 1) {
      edge += 1;
      const outerSize = outerSizeForEdge(edge, available);
      expect(edgeOf(outerSize, available)).toBeCloseTo(edge, 6);
    }
    expect(edge).toBe(edgeOf(408, available) + 900);
  });

  it('moves the edge exactly as far as the pointer when shrinking', () => {
    const available = 1096;
    let edge = edgeOf(1218, available); // frame already wider than the stage
    for (let step = 0; step < 700; step += 1) {
      edge -= 1;
      const outerSize = outerSizeForEdge(edge, available);
      expect(edgeOf(outerSize, available)).toBeCloseTo(edge, 6);
    }
  });
});

describe('preview target selection', () => {
  it('defaults to the local node and offers it first', () => {
    expect(PREVIEW_TARGETS[0]?.alias).toBe(DEFAULT_TARGET);
    expect(readTarget(null)).toBe(DEFAULT_TARGET);
    expect(readTarget('')).toBe(DEFAULT_TARGET);
  });

  it('round-trips every alias the left console can offer', () => {
    expect(PREVIEW_TARGETS.length).toBeGreaterThan(1);
    for (const entry of PREVIEW_TARGETS) expect(readTarget(entry.alias)).toBe(entry.alias);
  });

  it('falls back for unknown or differently-cased aliases', () => {
    expect(readTarget('nope')).toBe(DEFAULT_TARGET);
    expect(readTarget('PEER-B')).toBe(DEFAULT_TARGET);
    // No trimming or fuzzy matching: a padded alias is not the offered alias.
    expect(readTarget(' peer-b ')).toBe(DEFAULT_TARGET);
  });
});
