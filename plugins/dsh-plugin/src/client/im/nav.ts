/**
 * Navigation and injection contracts for the community-IM surface.
 *
 * The app is a small stack navigator: the primary tabs are roots, and every
 * drill-in screen (conversation, info, profile, community, settings, search…)
 * is a route pushed on top. The shell also owns sheets and media overlays.
 *
 * The Host only supplies the panel props (`t`, `sessionId`, `target`). The
 * community dataset arrives inside the optional `StatusPayload.community`
 * field; capability data arrives through the existing Host routes and is passed
 * to the IM surface as `bridge`, so screens can render capability channels
 * without importing any Host-route code themselves.
 * @module
 */

import type { ReactNode } from 'react';
import type { HostingStep } from '../../onboarding.js';
import type { GuidePage } from '../onboarding/screen.js';
import type { GuideSession } from '../onboarding/use-guide.js';
import type {
  CatalogEntry,
  CatalogPayload,
  DroppedEntry,
  Failure,
  Manifest,
  ManagedNode,
  NodeHealth,
  RequestState,
  StatusPayload,
  ToolEntry,
  ToolsPayload,
  Translate,
  AdminStatus,
} from '../types.js';
import type { ImAction } from './actions.js';
import type { ImCommand, ImCommandReceipt } from './commands.js';
import type { IconName } from './icons.js';
import type { useRecentHistory } from './recent-history.js';
import type { ImBootstrap, ImMedia, ImState } from './types.js';

/** Top-level product navigation. */
export type ImTab = 'chats' | 'members' | 'favorites' | 'profile';

/** Detail tabs of a group/channel/community info page. */
export type ImInfoTab = 'members' | 'media' | 'files' | 'links' | 'voice' | 'function';

/** Global-search result filters. */
export type ImSearchFilter = 'chats' | 'messages' | 'media' | 'files' | 'links' | 'music' | 'voice';

/** Settings pages reachable from the profile tab. */
export type ImSettingsPage =
  | 'plugin'
  | 'account'
  | 'avatar'
  | 'passkeys'
  | 'edit-profile'
  | 'notifications'
  | 'privacy'
  | 'data'
  | 'appearance'
  | 'folders'
  | 'devices'
  | 'language'
  | 'stickers'
  | 'about';

/** Creation flows opened from the new-item sheet or members screen. */
export type ImCreateKind = 'group' | 'channel' | 'community' | 'folder';

/** One entry of the app's navigation stack. */
export type ImRoute =
  | { name: 'tabs'; tab: ImTab }
  | { name: 'onboarding'; page: GuidePage; step?: HostingStep; replay?: true }
  | { name: 'chat'; chatId: string; messageId?: string }
  | { name: 'governance'; chatId: string }
  | { name: 'info'; chatId: string; tab?: ImInfoTab }
  | { name: 'user'; userId: string }
  | { name: 'community'; communityId: string }
  | { name: 'community-members'; communityId: string }
  | { name: 'community-notifications'; communityId: string }
  | { name: 'notifications' }
  | { name: 'discovery' }
  | { name: 'discovery-address'; mode: 'link' | 'site'; address?: string }
  | { name: 'discovery-site'; origin: string }
  | { name: 'discovery-sources' }
  | { name: 'community-accounts'; origin?: string }
  | { name: 'community-invites'; communityId: string }
  | { name: 'community-preview'; previewId: string }
  | { name: 'archived' }
  | { name: 'search'; mode: 'global' | 'chat'; chatId?: string; filter?: ImSearchFilter }
  | { name: 'settings'; page: Exclude<ImSettingsPage, 'edit-profile'> }
  | { name: 'settings'; page: 'edit-profile'; origin?: string }
  | { name: 'create'; kind: ImCreateKind; folderId?: string; communityId?: string }
  | { name: 'community-operations'; communityId: string }
  | { name: 'package-audit'; packageId: string }
  | { name: 'operations'; chatId: string }
  | { name: 'tools' }
  | { name: 'control' }
  | { name: 'invoke' }
  | {
      name: 'admin';
      guideEndpoint?: string;
      selected?: 'local' | ManagedNode;
      writable?: boolean;
      edit?: true;
    }
  | { name: 'secrets' };

/** One selectable row of a bottom action sheet. */
export interface ImSheetItem {
  id?: string;
  label: string;
  hint?: string;
  icon?: IconName;
  emoji?: string;
  danger?: boolean;
  /** Renders a leading checkbox; only meaningful for toggle rows. */
  checked?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
}

/** Description of the shell's action sheet. */
export interface ImActionSheetConfig {
  title?: string;
  subtitle?: string;
  items: ImSheetItem[];
  cancelLabel?: string;
}

export interface ImSelectOption {
  id: string;
  title: string;
  icon?: ReactNode;
  keywords?: string;
}

export interface ImSelectSheetConfig {
  kind: 'select';
  title: string;
  searchPlaceholder: string;
  options: readonly ImSelectOption[];
  value: string;
  onChange: (id: string) => void;
}

/** Description of the sheet currently shown by the shell. */
export type ImSheetConfig = ImActionSheetConfig | ImSelectSheetConfig;

/** Request to open the full-screen media viewer. */
export interface ImMediaRequest {
  items: ImMedia[];
  index: number;
  title?: string;
  caption?: string;
  chatId?: string;
  messageId?: string;
}

/** Imperative shell operations available to every screen. */
export interface ImUi {
  push(route: ImRoute): void;
  replace(route: ImRoute): void;
  back: () => void;
  /** Return to the guide's entry screen, optionally opening a real task from there. */
  exitGuide(destination?: Exclude<ImRoute, { name: 'tabs' | 'onboarding' }>): void;
  /** Replace the whole stack with the tab root of one tab. */
  reset(tab: ImTab): void;
  sheet(config: ImSheetConfig, trigger?: HTMLElement): void;
  toast(text: string, emoji?: string): void;
  openMedia(request: ImMediaRequest): void;
  /** Open the creation sheet for the authorized scope. */
  compose(communityId?: string): void;
  setFolder(folderId: string): void;
  toggleCommunity(communityId: string): void;
}

/**
 * Capability data the panel already loaded from the Host routes.
 *
 * It is passed through unchanged so the IM surface can render the capability
 * channels in the chat list and keep the enable/invoke/admin surfaces operable
 * in the same app shell.
 */
export interface CapabilityBridge {
  catalogAlias?: string;
  entries: CatalogEntry[];
  dropped: DroppedEntry[];
  nodes: NodeHealth[];
  enabledTools: ToolEntry[];
  status: RequestState<StatusPayload>;
  catalog: RequestState<CatalogPayload>;
  tools: RequestState<ToolsPayload>;
  detail: RequestState<CatalogPayload>;
  sessionId?: string;
  busy: string;
  actionError: Failure | null;
  admin: AdminStatus | null;
  refresh(): void;
  loadCatalog(): void;
  viewManifest(entry: CatalogEntry): void;
  enable(manifest: Manifest): void;
  disable(toolName: string): void;
}

/** Everything a screen reads from the app shell. */
export interface ImAppContextValue {
  t: Translate;
  state: ImState;
  bootstrap?: ImBootstrap | null;
  recentHistory?: ReturnType<typeof useRecentHistory>;
  dispatch: (action: ImAction) => void;
  commands: { busy: boolean; submit: (command: ImCommand) => Promise<ImCommandReceipt | null> };
  ui: ImUi;
  capability: CapabilityBridge;
  guide?: GuideSession;
  /** Current root tab; stays meaningful while a drill-in screen is open. */
  tab: ImTab;
  /** Topmost route. */
  route: ImRoute;
  /** Selected chat-folder id (`all` by default). */
  folderId: string;
  /** Community ids whose chats are expanded inline in the list. */
  expandedCommunities: readonly string[];
}

/** One overlay rendered by the shell above the current screen. */
export interface ImOverlayHostProps {
  children?: ReactNode;
}
