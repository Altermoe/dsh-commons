/**
 * Cross-screen component contracts.
 *
 * The shell composes screens, and a few components straddle two owners (the
 * conversation screen hosts the composer; the shell hosts the media/story/call
 * overlays). Their props are pinned here so parallel work cannot drift: both
 * consumers and the shell import these types instead of redeclaring them.
 * @module
 */

import type { ReactNode } from 'react';
import type { ImCallRequest, ImMediaRequest, ImSearchFilter, ImStoryRequest } from './nav.js';
import type { ImMessage } from './types.js';

/** Props of the conversation composer. */
export interface ComposerProps {
  chatId: string;
  /** Message being replied to; renders the reply bar above the input. */
  replyTo?: ImMessage;
  /** Message being edited; renders the edit bar above the input. */
  editing?: ImMessage;
  /** Clear the reply/edit context (after send, cancel or escape). */
  onClearContext: () => void;
  /** Read-only channel composer: disabled with a hint. */
  disabled?: boolean;
  disabledHint?: string;
}

/** Props of the full-screen media viewer overlay. */
export interface MediaViewerProps {
  request: ImMediaRequest;
  onClose: () => void;
}

/** Props of the story viewer overlay. */
export interface StoryViewerProps {
  request: ImStoryRequest;
  onClose: () => void;
}

/** Props of the mock call overlay. */
export interface CallOverlayProps {
  request: ImCallRequest;
  onClose: () => void;
}

/** Props of the global-search screen. */
export interface SearchScreenProps {
  mode: 'global' | 'chat';
  chatId?: string;
  filter?: ImSearchFilter;
}

/** Props of one settings sub-page. */
export interface SettingsPageProps {
  page: string;
}

/** Optional children wrapper used by shell overlays. */
export type ShellChildren = { children?: ReactNode };
