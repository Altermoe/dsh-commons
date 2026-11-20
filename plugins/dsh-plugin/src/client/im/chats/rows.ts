/**
 * Row model of the conversation list.
 *
 * The chats screen shows a filtered, sorted projection of client state: chats
 * of the selected folder, minus the conversations that belong to a community
 * hub (those appear nested under the hub once it is expanded). Communities and
 * folders are product structures, but the list arithmetic stays here so the
 * screen component only renders.
 *
 * A visual Host sends no community payload at all, so every lookup tolerates
 * missing rows and returns `undefined` instead of assuming a join succeeds.
 * @module
 */

import {
  chatById,
  chatInFolder,
  chatUnread,
  communityById,
  communityUnread,
  sortChats,
} from '../model.js';
import type { ImChat, ImCommunity, ImFolder, ImState } from '../types.js';

/** The selected folder record; an unknown id behaves like "All chats". */
export function folderById(state: ImState, folderId: string): ImFolder | undefined {
  return state.folders.find((folder) => folder.id === folderId);
}

/** Whether a chat belongs to the selected folder. */
export function chatIsInFolder(state: ImState, chat: ImChat, folderId: string): boolean {
  const folder = folderById(state, folderId);
  if (folder === undefined || folder.id === 'all') return true;
  // `chatInFolder` owns the kind/unread rules; the explicit per-chat folder
  // membership is the second half of the same question.
  if (chatInFolder(state, chat, folder)) return true;
  return (chat.folderIds ?? []).includes(folder.id);
}

/**
 * The community a `community`-kind chat stands for.
 *
 * The bootstrap may link the hub chat with `communityId` or reuse the community
 * id as the chat id; both layouts resolve here.
 */
export function communityOfChat(state: ImState, chat: ImChat): ImCommunity | undefined {
  if (chat.kind !== 'community') return undefined;
  if (chat.communityId !== undefined) {
    const linked = communityById(state, chat.communityId);
    if (linked !== undefined) return linked;
  }
  return communityById(state, chat.id);
}

/** A chat shown only inside its expanded community row. */
export function isCommunityChild(state: ImState, chat: ImChat): boolean {
  if (chat.kind === 'community') return false;
  if (chat.communityId === undefined) return false;
  return communityById(state, chat.communityId) !== undefined;
}

/** Unread count of a top-level row; a community hub aggregates its chats. */
export function rowUnread(state: ImState, chat: ImChat): number {
  const community = communityOfChat(state, chat);
  if (community === undefined) return chatUnread(state, chat);
  return chatUnread(state, chat) + communityUnread(state, community);
}

/** Top-level rows of one folder: archived and community-nested chats excluded. */
export function topLevelChats(state: ImState, folderId: string): ImChat[] {
  const chats = state.chats.filter(
    (chat) =>
      chat.archived !== true &&
      !isCommunityChild(state, chat) &&
      chatIsInFolder(state, chat, folderId),
  );
  return sortChats(state, chats);
}

/** Chats nested under one expanded community, in hub order, archived excluded. */
export function communityChildChats(state: ImState, community: ImCommunity): ImChat[] {
  return community.chatIds
    .map((id) => chatById(state, id))
    .filter((chat): chat is ImChat => chat !== undefined && chat.archived !== true);
}

/** Unread total of one folder's visible rows, used by the capsule badges. */
export function folderUnread(state: ImState, folder: ImFolder): number {
  return topLevelChats(state, folder.id).reduce((sum, chat) => sum + rowUnread(state, chat), 0);
}

/** Chats of the archive, pinned first then by recency. */
export function archivedChats(state: ImState): ImChat[] {
  return sortChats(
    state,
    state.chats.filter((chat) => chat.archived === true),
  );
}
