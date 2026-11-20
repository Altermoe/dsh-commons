/**
 * Scenario catalogue and frame constraints for the developer preview.
 *
 * Each scenario entry is one forced UI state: the id selects the mock transport
 * behaviour, the copy explains what a reviewer should be looking at. The frame
 * constraints are the direct-manipulation range of the stage: the width is the
 * panel's own content width — what DSH's resizable right column hands to
 * `.dshc-root` — not the decorative bezel around it.
 *
 * Preview only - nothing here reaches `client.js`.
 * @module
 */
import type { PreviewScenario } from '../mock/fixtures.js';

/** One selectable preview state. */
export interface ScenarioMeta {
  id: PreviewScenario;
  /** Short name shown on the scene button. */
  name: string;
  /** What changes inside the panel. */
  effect: string;
}

/** Scene buttons, in review order: happy path first, failures last. */
export const SCENARIOS: readonly ScenarioMeta[] = [
  { id: 'ready', name: '完整数据', effect: '本地 + peer 目录、已启用工具、可调用' },
  { id: 'skeleton', name: '骨架屏', effect: '所有路由挂起，加载占位常驻' },
  { id: 'slow', name: '慢网络', effect: '2.4 秒后返回，先看到骨架' },
  { id: 'empty', name: '空数据', effect: '没有能力，也没有已启用工具' },
  { id: 'error', name: '状态路由错误', effect: 'status 返回 500，全局错误块 + 重试' },
  { id: 'offline', name: '节点离线', effect: 'peer 全部离线，调用返回失败' },
  { id: 'unconfigured', name: '未配置', effect: '配置引导横幅 + 重试' },
];

/**
 * Border constraints of the draggable stage frame, in CSS pixels.
 *
 * The host owns a resizable right column: 300px is the tracked column's drag
 * floor, 220px is the floating pane's minimum, and the default tracked column
 * is about 45% of the frame. 1200px is the widest a desktop column realistically
 * gets, and 844px is the phone-ish reference height of the preview.
 */
export const FRAME_LIMITS = {
  minWidth: 220,
  defaultWidth: 390,
  maxWidth: 1200,
  minHeight: 420,
  defaultHeight: 844,
  maxHeight: 1100,
  /** One arrow-key step, and the larger step while Shift is held. */
  step: 8,
  largeStep: 32,
} as const;

/** Width presets: the two host floors, the default, and one per wider band. */
export const FRAME_WIDTH_PRESETS = [220, 300, 390, 480, 720, 1000] as const;

/** One offered width preset. */
export type FrameWidthPreset = (typeof FRAME_WIDTH_PRESETS)[number];

/** Clamp a width into the draggable range. */
export function clampFrameWidth(width: number): number {
  return clampDimension(width, FRAME_LIMITS.minWidth, FRAME_LIMITS.maxWidth);
}

/** Clamp a height into the draggable range. */
export function clampFrameHeight(height: number): number {
  return clampDimension(height, FRAME_LIMITS.minHeight, FRAME_LIMITS.maxHeight);
}

/** Read the `frame` URL parameter (panel content width); garbage falls back to the default. */
export function readFrameWidth(raw: string | null): number {
  return readDimension(raw, FRAME_LIMITS.defaultWidth, clampFrameWidth);
}

/** Read the `height` URL parameter (stage content height); garbage falls back to the default. */
export function readFrameHeight(raw: string | null): number {
  return readDimension(raw, FRAME_LIMITS.defaultHeight, clampFrameHeight);
}

/** Round to whole CSS pixels and keep the value inside the inclusive range. */
function clampDimension(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Parse one URL dimension: absent, empty or non-numeric falls back, numeric is clamped. */
function readDimension(
  raw: string | null,
  fallback: number,
  clampDimensionValue: (value: number) => number,
): number {
  if (raw === null || raw.trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? clampDimensionValue(value) : fallback;
}
