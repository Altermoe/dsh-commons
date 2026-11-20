/**
 * Width contract of the Commons panel.
 *
 * `layout.ts` is the single source of truth for the band ladder: the stylesheet
 * interpolates `PANEL_BREAKPOINTS`, and the developer preview labels the frame
 * through `panelBand`. These cases pin the boundary table itself so moving a
 * breakpoint cannot silently change which band a measured width falls into.
 */
import { describe, expect, it } from 'vitest';
import { PANEL_BANDS, PANEL_BREAKPOINTS, panelBand } from './layout.js';
import type { PanelBand } from './layout.js';

/** Measured width in CSS pixels → band, one row per boundary and band body. */
const BOUNDARY_CASES: readonly (readonly [number, PanelBand])[] = [
  [-1, 'mini'],
  [0, 'mini'],
  [259, 'mini'],
  [259.5, 'mini'],
  [260, 'compact'],
  [300, 'compact'],
  [359, 'compact'],
  [359.5, 'compact'],
  [360, 'regular'],
  [420, 'regular'],
  [479, 'regular'],
  [480, 'wide'],
  [600, 'wide'],
  [719, 'wide'],
  [720, 'expanded'],
  [1000, 'expanded'],
  [1200, 'expanded'],
  [Number.NaN, 'mini'],
  [Number.POSITIVE_INFINITY, 'mini'],
  [Number.NEGATIVE_INFINITY, 'mini'],
];

describe('panelBand', () => {
  it.each(BOUNDARY_CASES)('maps a %p px measured width to %s', (width, band) => {
    expect(panelBand(width)).toBe(band);
  });

  it('never walks backwards as the measured width grows', () => {
    let previous = 0;
    for (let width = 0; width <= 1_300; width += 1) {
      const rank = PANEL_BANDS.indexOf(panelBand(width));
      expect(rank).toBeGreaterThanOrEqual(0);
      expect(rank).toBeGreaterThanOrEqual(previous);
      previous = rank;
    }
  });

  it('flips to the next band exactly at each declared lower bound', () => {
    const thresholds = Object.values(PANEL_BREAKPOINTS);
    PANEL_BANDS.forEach((band, index) => {
      if (index === 0) return;
      const lowerBound = thresholds[index - 1];
      const previousBand = PANEL_BANDS[index - 1];
      if (lowerBound === undefined || previousBand === undefined) {
        throw new Error(`band ${band} has no declared lower bound`);
      }
      expect(panelBand(lowerBound - 1)).toBe(previousBand);
      expect(panelBand(lowerBound)).toBe(band);
    });
  });
});

describe('PANEL_BREAKPOINTS', () => {
  it('declares one strictly increasing lower bound per non-mini band', () => {
    const thresholds = Object.values(PANEL_BREAKPOINTS);
    expect(thresholds).toHaveLength(PANEL_BANDS.length - 1);
    expect(Object.keys(PANEL_BREAKPOINTS)).toEqual(PANEL_BANDS.slice(1));
    expect(thresholds.every((value) => Number.isInteger(value) && value > 0)).toBe(true);
    for (const [index, value] of thresholds.entries()) {
      if (index === 0) continue;
      expect(value).toBeGreaterThan(thresholds[index - 1] ?? 0);
    }
  });
});

describe('PANEL_BANDS', () => {
  it('lists the bands from narrowest to widest', () => {
    expect(PANEL_BANDS).toEqual(['mini', 'compact', 'regular', 'wide', 'expanded']);
  });

  it('matches the domain panelBand can actually return', () => {
    const observed = new Set<PanelBand>();
    for (let width = 0; width <= 1_300; width += 1) observed.add(panelBand(width));
    for (const width of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      observed.add(panelBand(width));
    }
    expect(observed).toEqual(new Set(PANEL_BANDS));
  });
});
