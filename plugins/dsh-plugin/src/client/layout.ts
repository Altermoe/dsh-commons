/**
 * Width contract of the Commons panel.
 *
 * The panel is a guest in DSH's right column, and that column is resizable: the
 * tracked column is clamped to 300px on the low end and 70% of the frame on the
 * high end, while a floating pane can be dragged down to 220px. The panel's
 * width is therefore a property of its *container*, not of the viewport, so
 * layout adapts through container queries (`responsive.ts`) rather than media
 * queries.
 *
 * These breakpoints are the single source of truth: the stylesheet, the
 * developer preview and the unit tests all read them from here.
 *
 * | band     | width     | host form it covers                          |
 * | -------- | --------- | -------------------------------------------- |
 * | mini     | < 260     | floating pane minimum (220px), split panes    |
 * | compact  | 260..359  | tracked column dragged to its 300px floor     |
 * | regular  | 360..479  | a narrow tracked column                       |
 * | wide     | 480..719  | the default 45%-of-frame tracked column       |
 * | expanded | >= 720    | dragged wide and fullscreen panels            |
 * @module
 */

/** Layout band resolved from the panel's content width. */
export type PanelBand = 'mini' | 'compact' | 'regular' | 'wide' | 'expanded';

/** Lower bounds of each non-mini band, in CSS pixels. */
export const PANEL_BREAKPOINTS = {
  /** Below this the panel is a floating pane or a split half. */
  compact: 260,
  /** The tracked column's drag floor is 300px; this band owns the floor. */
  regular: 360,
  /** Host default is about 45% of the frame, which lands here on laptops. */
  wide: 480,
  /** Above this the column is wide enough for multi-column content. */
  expanded: 720,
} as const;

/** Above this panel width, the section navigation and detail sit side by side. */
export const SPLIT_LAYOUT_BREAKPOINT = 500;

/** Minimum detail-pane content width for four community shortcuts on one row. */
export const COMMUNITY_SHORTCUT_ROW_WIDTH = 316;

/** Section navigation widths in CSS pixels, also capped at half the panel. */
export const SECTION_NAV_WIDTH = { min: 144, initial: 220, max: 320 } as const;

/** Bands from narrowest to widest. */
export const PANEL_BANDS: readonly PanelBand[] = ['mini', 'compact', 'regular', 'wide', 'expanded'];

/**
 * Resolve the band for a measured content width.
 *
 * Non-finite widths fall back to `mini`: the value comes from layout
 * measurements, and a band must still be defined before the first measurement.
 * @param width - panel content width in CSS pixels.
 * @returns the band whose range contains `width`.
 */
export function panelBand(width: number): PanelBand {
  if (!Number.isFinite(width)) return 'mini';
  if (width >= PANEL_BREAKPOINTS.expanded) return 'expanded';
  if (width >= PANEL_BREAKPOINTS.wide) return 'wide';
  if (width >= PANEL_BREAKPOINTS.regular) return 'regular';
  if (width >= PANEL_BREAKPOINTS.compact) return 'compact';
  return 'mini';
}
