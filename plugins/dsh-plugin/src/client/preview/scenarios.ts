/**
 * Scenario catalogue for the developer preview.
 *
 * Each entry is one forced UI state: the id selects the mock transport
 * behaviour, the copy explains what a reviewer should be looking at. Preview
 * only - nothing here reaches `client.js`.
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

/** Frame widths the stage offers, matching the narrow right-sidebar budget. */
export const FRAME_WIDTHS = [320, 390, 430] as const;

/** One offered frame width. */
export type FrameWidth = (typeof FRAME_WIDTHS)[number];
