import {
  chatInFolder,
  chatSortKey,
  chatUnread,
  communityChats,
  communityForChat,
  communityUnread,
  sortChats,
  visibleChats,
} from '../model.js';
import type { ImChat, ImCommunity, ImFolder, ImState } from '../types.js';

export type ImListRow =
  | { kind: 'chat'; chat: ImChat }
  | { kind: 'community'; community: ImCommunity; children: ImChat[]; unread: number };

/** An unknown folder behaves like All. */
export function folderById(state: ImState, folderId: string): ImFolder | undefined {
  return state.folders.find((folder) => folder.id === folderId);
}

function matchesFolder(state: ImState, chat: ImChat, folder: ImFolder | undefined): boolean {
  if (chat.kind === 'saved' || chat.archived === true) return false;
  return (
    chatInFolder(state, chat, folder) ||
    (folder !== undefined &&
      folder.builtin !== true &&
      chat.folderIds?.includes(folder.id) === true)
  );
}

export function listRows(state: ImState, folderId: string): ImListRow[] {
  const folder = folderById(state, folderId);
  const byActivity: { row: ImListRow; at: number; pinned: boolean }[] = [];
  for (const community of state.communities) {
    if (!community.isMember) continue;
    const children = communityChats(state, community).filter((chat) =>
      matchesFolder(state, chat, folder),
    );
    if (folder !== undefined && folder.id !== 'all' && children.length === 0) continue;
    byActivity.push({
      row: { kind: 'community', community, children, unread: communityUnread(state, community) },
      at: Math.max(0, ...children.map((chat) => chatSortKey(state, chat))),
      pinned: children.some((chat) => chat.pinned === true),
    });
  }
  for (const chat of visibleChats(state)) {
    const community = communityForChat(state, chat.id);
    if (
      (community !== undefined && (community.isMember || chat.myRole === undefined)) ||
      !matchesFolder(state, chat, folder)
    )
      continue;
    byActivity.push({
      row: { kind: 'chat', chat },
      at: chatSortKey(state, chat),
      pinned: chat.pinned === true,
    });
  }
  return byActivity
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at)
    .map(({ row }) => row);
}

/** Count matching conversations once, independently of expansion. */
export function folderUnread(state: ImState, folder: ImFolder): number {
  return visibleChats(state)
    .filter((chat) => matchesFolder(state, chat, folder))
    .reduce((sum, chat) => sum + chatUnread(state, chat), 0);
}

export function archivedChats(state: ImState): ImChat[] {
  return sortChats(
    state,
    visibleChats(state).filter((chat) => chat.kind !== 'saved' && chat.archived === true),
  );
}
