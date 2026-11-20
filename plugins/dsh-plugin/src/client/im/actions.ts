/**
 * Every local mutation the community-IM surface can perform.
 *
 * New rows carry their ids and timestamps from the caller (`model.ts` helpers)
 * so the reducer stays pure and unit-testable. There is no IM backend in the
 * MVP: these actions only ever touch the in-memory client state.
 * @module
 */

import type {
  ImChat,
  ImPoll,
  ImUser,
  ImCommunity,
  ImFolder,
  ImMessage,
  ImProfileDraft,
  ImSettings,
  ImStoryItem,
  ImRole,
} from './types.js';

/** The signed-in account changed its profile photo. */
export type ImProfileDraftPatch = ImProfileDraft;

/** All actions accepted by `imReducer`. */
export type ImAction =
  | { type: 'send'; chatId: string; message: ImMessage }
  /** Register a newly created poll before sending the message that references it. */
  | { type: 'add-poll'; poll: ImPoll }
  /** Add a user created from the contacts flow. */
  | { type: 'add-user'; user: ImUser }
  | { type: 'receive'; chatId: string; message: ImMessage; unread?: boolean }
  | { type: 'edit'; chatId: string; messageId: string; text: string; at: string }
  | { type: 'delete-messages'; chatId: string; messageIds: string[] }
  | { type: 'clear-history'; chatId: string }
  | { type: 'forward'; toChatId: string; messages: ImMessage[] }
  | { type: 'react'; chatId: string; messageId: string; emoji: string }
  | { type: 'vote'; pollId: string; optionId: string }
  | { type: 'pin-message'; chatId: string; messageId: string | null }
  | { type: 'set-draft'; chatId: string; text: string }
  | { type: 'read'; chatId: string }
  | { type: 'mark-unread'; chatId: string }
  | { type: 'toggle-mute'; chatId: string }
  | { type: 'toggle-pin'; chatId: string }
  | { type: 'toggle-archive'; chatId: string }
  | { type: 'delete-chat'; chatId: string }
  | { type: 'join-community'; communityId: string }
  | { type: 'leave-community'; communityId: string }
  | { type: 'see-story'; storyId: string; itemId?: string }
  | { type: 'add-story'; item: ImStoryItem }
  | { type: 'delete-story'; storyId: string }
  | {
      type: 'add-call';
      call: {
        id: string;
        userId: string;
        kind: 'voice' | 'video';
        direction: 'incoming' | 'outgoing' | 'missed';
        at: string;
        durationSec?: number;
        missed?: boolean;
      };
    }
  | { type: 'delete-call'; callId: string }
  | { type: 'set-profile'; draft: ImProfileDraftPatch }
  | { type: 'create-folder'; folder: ImFolder }
  | { type: 'update-folder'; folder: ImFolder }
  | { type: 'delete-folder'; folderId: string }
  | { type: 'set-setting'; key: keyof ImSettings; value: ImSettings[keyof ImSettings] }
  | { type: 'create-chat'; chat: ImChat; welcome?: ImMessage }
  | { type: 'create-community'; community: ImCommunity }
  | { type: 'block-user'; userId: string; blocked: boolean }
  | { type: 'remember-search'; query: string }
  | { type: 'clear-search-history' };

/** Role labels used by member lists; shared by info and profile screens. */
export const ROLE_ORDER: readonly ImRole[] = ['owner', 'admin', 'member', 'bot', 'subscriber'];
