/**
 * Structural view of the Cordis plugin context the browser half uses. DSH is a
 * runtime host only: no `@deepseek-ai/*` type is imported, and every member here
 * is exercised by the client contract test or the live page.
 * @module
 */
import type { Translate } from './types.js';

/** Slot registry face exposed to a client plugin. */
export interface SlotService {
  /** Run a registration once the named slot is declared. */
  inject(key: string, callback: () => unknown): void;
  /** Register one component at a slot position. */
  register(options: object, component: unknown): () => void;
}

/** Locale service: per-namespace dictionaries plus a bound translator. */
export interface LocaleService {
  register(ns: string, locale: string, dict: Record<string, string>): () => void;
  bind(ns: string): Translate;
}

/** One guide entry offered by the right sidebar's add menu. */
export interface TabGuideEntry {
  id: string;
  order: number;
  title: () => string;
  description: () => string;
}

/** Right-sidebar tab type definition. */
export interface TabDefinition {
  id: string;
  kind: string;
  priority: string;
  title: () => string;
  guide: TabGuideEntry[];
}

/** Right-sidebar tab registry. */
export interface SidebarRightTabsService {
  register(definition: TabDefinition): () => void;
}

/** Right-sidebar opener. */
export interface SidebarRightService {
  openTab(kind: string): void;
}

/** The context surface this plugin is allowed to touch. */
export interface PluginContext {
  slots: SlotService;
  sidebarRightTabs: SidebarRightTabsService;
  sidebarRight: SidebarRightService;
  locale: LocaleService;
  /** Register a disposable side effect owned by the plugin fiber. */
  effect(callback: () => unknown, label?: string): () => void;
  /** Wait for the listed services, then run with the scoped context. */
  inject(dependencies: readonly string[], callback: (scoped: PluginContext) => void): void;
}
