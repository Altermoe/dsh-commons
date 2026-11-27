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
import { LOCAL_ALIAS, OFFLINE_ALIAS, PEER_ALIAS } from '../mock/fixtures.js';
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
  { id: 'ready', name: '完整数据', effect: '按宿主契约加载会话、社区与能力频道' },
  { id: 'mvp', name: 'MVP 素材', effect: '浏览原始 MVP 的附件、贴纸及其他演示素材' },
  { id: 'discovery', name: '社区发现与加入', effect: '普通新人，双客户端登录和索引刷新' },
  {
    id: 'nocommunity',
    name: '无社区数据',
    effect: '只返回能力目录，验证 IM 退化界面',
  },
  {
    id: 'operator',
    name: '频道运营者',
    effect: '可创建会话，综合讨论为管理员，求助答疑为普通成员',
  },
  { id: 'nonoperator', name: '普通成员', effect: '可阅读和参与已加入的群组与频道，可调整个人视图' },
  { id: 'skeleton', name: '骨架屏', effect: '所有路由挂起，加载占位常驻' },
  { id: 'slow', name: '慢网络', effect: '2.4 秒后返回，先看到骨架' },
  { id: 'empty', name: '空数据', effect: '没有社区数据，也没有能力目录' },
  { id: 'error', name: '状态路由错误', effect: '聊天页显示连接错误与重试，导航仍可用' },
  { id: 'offline', name: '节点离线', effect: 'peer 全部离线，调用返回失败' },
  { id: 'unconfigured', name: '未配置密钥', effect: '社区发现与插件设置可用，能力工具待配置' },
];

/** Every node alias the target control can hand to the panel. */
export type PreviewTarget = typeof LOCAL_ALIAS | typeof PEER_ALIAS | typeof OFFLINE_ALIAS;

/** One node the preview can point the panel at. */
export interface TargetMeta {
  alias: PreviewTarget;
  /** Short name shown on the segmented button. */
  name: string;
  /** What the panel shows while this node is selected. */
  effect: string;
}

/**
 * Targets the left console can bind the panel to.
 *
 * This is preview chrome, not product UI: the shipped panel renders one Host
 * target and has no node switch. Keeping the switch here is what lets the right
 * frame show only controls a business user would ever see.
 */
export const PREVIEW_TARGETS: readonly TargetMeta[] = [
  { alias: LOCAL_ALIAS, name: '本机', effect: 'local · 本机目录，仅可浏览' },
  {
    alias: PEER_ALIAS,
    name: PEER_ALIAS,
    effect: `${PEER_ALIAS} · peer 目录，可启用/调用`,
  },
  {
    alias: OFFLINE_ALIAS,
    name: OFFLINE_ALIAS,
    effect: `${OFFLINE_ALIAS} · 离线 peer，目录返回 PEER_UNREACHABLE`,
  },
];

/** Default target: the local node, matching the Host's default binding. */
export const DEFAULT_TARGET: PreviewTarget = LOCAL_ALIAS;

/** Read the `target` URL parameter; unknown aliases fall back to the default. */
export function readTarget(raw: string | null): PreviewTarget {
  return PREVIEW_TARGETS.find((entry) => entry.alias === raw)?.alias ?? DEFAULT_TARGET;
}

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

/**
 * Invert the stage's centred layout: map one grabbed edge's offset from the
 * stage's content origin back to the frame's outer size.
 *
 * The stage centres the frame while it fits (`margin:auto`), so the frame grows
 * symmetrically: the grabbed edge sits at `(available + size) / 2` and a size
 * change of `d` moves it by only `d / 2`. Once the frame outgrows the available
 * extent the auto margins collapse, the frame is anchored at the content origin
 * and the edge moves 1:1. Inverting both regimes is what keeps the grabbed edge
 * exactly under the pointer for the whole drag; the size therefore changes
 * twice as fast as the pointer while the frame still fits, and 1:1 after it
 * overflows. `available` is measured per pointer move, so a scrollbar appearing
 * mid-drag cannot shift the edge away from the pointer.
 */
export function outerSizeForEdge(edgeOffset: number, available: number): number {
  return edgeOffset <= available ? 2 * edgeOffset - available : edgeOffset;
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
