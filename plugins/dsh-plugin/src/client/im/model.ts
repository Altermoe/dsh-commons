/**
 * Pure selectors and formatters for the community-IM surface.
 *
 * Everything here is a function of client state plus an explicit `now`, so the
 * node unit project can pin sorting, filtering, search, excerpt and date labels
 * without a DOM or React runtime. Components never reach into raw collections
 * for these questions; they call a selector, which keeps the presentation rules
 * in one testable place.
 * @module
 */

import type { Translate } from '../types.js';
import type {
  ImChat,
  ImChatKind,
  ImCommunity,
  ImContent,
  ImFolder,
  ImLinkPreview,
  ImMedia,
  ImMessage,
  ImPoll,
  ImState,
  ImStory,
  ImUser,
} from './types.js';

/** Milliseconds per minute. */
export const MINUTE_MS = 60_000;

/** One day in milliseconds. */
export const DAY_MS = 86_400_000;

/** A formatted text token produced by `parseInline`. */
export interface ImTextToken {
  type: 'text' | 'bold' | 'italic' | 'code' | 'spoiler' | 'link' | 'mention';
  text: string;
  /** Present on `link` tokens. */
  href?: string;
}

/** One media row shared in a chat. */
export interface ImSharedMedia {
  messageId: string;
  media: ImMedia;
  caption?: string;
}

/** One file row shared in a chat. */
export interface ImSharedFile {
  messageId: string;
  name: string;
  sizeBytes: number;
  ext: string;
  createdAt: string;
}

/** One link row shared in a chat. */
export interface ImSharedLink {
  messageId: string;
  link: ImLinkPreview;
  createdAt: string;
}

/** One voice/audio row shared in a chat. */
export interface ImSharedVoice {
  messageId: string;
  title: string;
  durationSec: number;
  createdAt: string;
}

/** Search result in one conversation. */
export interface ImMessageHit {
  chatId: string;
  messageId: string;
  createdAt: string;
  senderName: string;
  text: string;
}

let localCounter = 0;

/** Monotonic ids for locally created rows; never parsed back. */
export function localId(prefix: string): string {
  localCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${localCounter.toString(36)}`;
}

/** Current clock as an ISO string; the one place client code reads `Date.now()`. */
export function nowIso(): string {
  return new Date().toISOString();
}

/** Avatar glyph: two Latin letters, or the single leading CJK character. */
export function initials(name: string): string {
  const cleaned = name.replace(/[^\p{L}\p{N}]/gu, '');
  const first = cleaned.slice(0, 1);
  if (/[\u3400-\u9fff]/.test(first)) return first;
  return cleaned.slice(0, 2).toUpperCase() || '?';
}

/** Look up one user by id. */
export function userById(state: ImState, userId: string | undefined): ImUser | undefined {
  if (userId === undefined || userId === '') return undefined;
  return state.users.find((user) => user.id === userId);
}

/** Display name of one user id, with a neutral fallback. */
export function userName(state: ImState, userId: string): string {
  if (userId === state.me.id) return state.me.name;
  return userById(state, userId)?.name ?? userId;
}

/** Look up one chat. */
export function chatById(state: ImState, chatId: string): ImChat | undefined {
  return state.chats.find((chat) => chat.id === chatId && chat.hidden !== true);
}

export function visibleChats(state: ImState): ImChat[] {
  return state.chats.filter((chat) => chat.hidden !== true);
}

/** Look up one community. */
export function communityById(state: ImState, id: string): ImCommunity | undefined {
  return state.communities.find((community) => community.id === id);
}

/** The sole source of community ownership is its ordered child list. */
export function communityForChat(state: ImState, chatId: string): ImCommunity | undefined {
  return state.communities.find((community) => community.chatIds.includes(chatId));
}

export function canCreateRoom(state: ImState, community?: ImCommunity): boolean {
  if (!state.permissions.credentialValid) return false;
  const packages = state.permissions.createPackages;
  return community === undefined
    ? packages.length > 0
    : community.canAddChats && packages.some(({ id }) => id === community.packageId);
}

export function canManageChat(state: ImState, chat: ImChat): boolean {
  return (
    state.permissions.credentialValid &&
    chat.kind !== 'saved' &&
    (chat.myRole === 'owner' || chat.myRole === 'admin')
  );
}

/** The community's rooms and authorized history, including rooms removed from the list. */
export function communityOperations(state: ImState, communityId: string) {
  const community = communityById(state, communityId);
  if (community === undefined || !state.permissions.credentialValid) return null;

  const roomsById = new Map(state.chats.map((chat) => [chat.id, chat]));
  const linkedIds = new Set(community.chatIds);
  const managed = community.chatIds.flatMap((id) => {
    const chat = roomsById.get(id);
    return chat !== undefined && canManageChat(state, chat) ? [chat] : [];
  });
  // Deleted standalone rooms are still reviewable by their service package owner.
  const audit = state.audit.filter(
    (entry) =>
      entry.communityId === community.id ||
      linkedIds.has(entry.chatId) ||
      (entry.communityId === undefined &&
        entry.packageId === community.packageId &&
        !roomsById.has(entry.chatId)),
  );
  const canCreate = canCreateRoom(state, community);
  if (!canCreate && managed.length === 0 && audit.length === 0) return null;
  return { community, canCreate, managed, audit };
}

export function canWriteChat(chat: ImChat): boolean {
  return chat.kind !== 'channel' && chat.myRole !== undefined && chat.sharedArchived !== true;
}

/** Display title of a chat. */
export function chatTitle(chat: ImChat): string {
  return chat.title ?? (chat.kind === 'saved' ? 'Saved Messages' : chat.id);
}

/** Avatar label for a room or the saved folder. */
export function chatAvatarLabel(chat: ImChat): string {
  if (chat.kind === 'saved') return '★';
  return initials(chatTitle(chat));
}

/** Look up one message. */
export function messageById(
  state: ImState,
  chatId: string,
  messageId: string,
): ImMessage | undefined {
  return state.messages[chatId]?.find((message) => message.id === messageId);
}

/** All messages of a chat, oldest first, tolerating missing history. */
export function chatMessages(state: ImState, chatId: string): ImMessage[] {
  return state.messages[chatId] ?? [];
}

/** The newest real (non-service) message of a chat. */
export function lastMessage(state: ImState, chatId: string): ImMessage | undefined {
  const messages = state.messages[chatId];
  if (messages === undefined || messages.length === 0) return undefined;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message !== undefined && message.content.type !== 'service') return message;
  }
  return undefined;
}

/** Timestamp used to order chat rows and show their list time. */
export function chatLastAt(state: ImState, chat: ImChat): string | undefined {
  const message = lastMessage(state, chat.id);
  if (message !== undefined) return message.createdAt;
  return chat.createdAt;
}

/** Sort key of a chat for the conversation list. */
export function chatSortKey(state: ImState, chat: ImChat): number {
  const iso = chatLastAt(state, chat);
  if (iso === undefined) return 0;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** Unread count of a chat; marked-unread chats report at least one. */
export function chatUnread(state: ImState, chat: ImChat): number {
  const count = chat.unreadCount ?? 0;
  if (count > 0) return count;
  return chat.manuallyUnread === true ? 1 : 0;
}

/** Total unread count across the non-archived chat list. */
export function totalUnread(state: ImState): number {
  return visibleChats(state)
    .filter((chat) => chat.archived !== true)
    .reduce((sum, chat) => sum + chatUnread(state, chat), 0);
}

/** Total unread grouped by community, for the collapsed community row. */
export function communityUnread(state: ImState, community: ImCommunity): number {
  return community.chatIds.reduce((sum, id) => {
    const chat = chatById(state, id);
    return chat === undefined || chat.archived === true ? sum : sum + chatUnread(state, chat);
  }, 0);
}

/** A chat belongs to a folder when its kind and unread state match. */
export function chatInFolder(state: ImState, chat: ImChat, folder: ImFolder | undefined): boolean {
  if (folder === undefined || folder.id === 'all') return true;
  if (folder.unreadOnly === true && chatUnread(state, chat) === 0) return false;
  const kinds = folder.kinds;
  if (kinds !== undefined && kinds.length > 0 && !kinds.includes(chat.kind)) return false;
  return true;
}

/** All selectable folders, including Unread. */
export function visibleFolders(state: ImState): ImFolder[] {
  return state.folders;
}

/** Search visible rooms by title or description. */
export function searchChats(state: ImState, query: string): ImChat[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [];
  return visibleChats(state).filter((chat) => {
    const title = chatTitle(chat).toLowerCase();
    if (title.includes(needle)) return true;
    if (chat.description !== undefined && chat.description.toLowerCase().includes(needle)) {
      return true;
    }
    return false;
  });
}

/** Short excerpt of one message body for the conversation list. */
export function excerptOf(content: ImContent, t: Translate): string {
  switch (content.type) {
    case 'text':
      return content.text;
    case 'photo':
      return content.caption ?? t('Photo');
    case 'video':
      return content.caption ?? t('Video');
    case 'voice':
      return t('Voice message');
    case 'audio':
      return `${t('Audio')} · ${content.title}`;
    case 'file':
      return `${t('File')} · ${content.name}`;
    case 'sticker':
      return `${content.emoji} ${t('Sticker')}`;
    case 'gif':
      return `${content.emoji} ${t('GIF')}`;
    case 'poll':
      return `📊 ${t('Poll')}`;
    case 'link':
      return `🔗 ${content.title}`;
    case 'location':
      return `📍 ${content.title}`;
    case 'contact':
      return `👤 ${t('Member')}`;
    case 'service':
      return content.text;
    default:
      return '';
  }
}

/** List excerpt including the sender prefix in group chats and channel posts. */
export function chatExcerpt(state: ImState, chat: ImChat, t: Translate): string {
  const message = lastMessage(state, chat.id);
  if (message === undefined) {
    return chat.description ?? '';
  }
  const body = excerptOf(message.content, t);
  if (message.senderId === '') return body;
  if (message.senderId === state.me.id) {
    return `${t('You')}: ${body}`;
  }
  if (chat.kind === 'group') {
    return `${userName(state, message.senderId)}: ${body}`;
  }
  return body;
}

/** Pinned chat row: pinned chats come first, then recency. */
export function sortChats(state: ImState, chats: ImChat[]): ImChat[] {
  return [...chats].sort((left, right) => {
    const pin = Number(right.pinned === true) - Number(left.pinned === true);
    if (pin !== 0) return pin;
    return chatSortKey(state, right) - chatSortKey(state, left);
  });
}

/** Chats belonging to a community, in hub order. */
export function communityChats(state: ImState, community: ImCommunity): ImChat[] {
  return community.chatIds
    .map((id) => chatById(state, id))
    .filter((chat): chat is ImChat => chat !== undefined);
}

/** Unique members of a community, owner first, then chat members. */
export function communityMembers(state: ImState, community: ImCommunity): ImUser[] {
  const ids = new Set<string>([community.ownerId]);
  for (const chat of communityChats(state, community)) {
    for (const id of chat.memberIds ?? []) ids.add(id);
  }
  return [...ids]
    .map((id) => userById(state, id))
    .filter((user): user is ImUser => user !== undefined);
}

/** Members and their role in this room, owner and admins first. */
export function chatMembers(
  state: ImState,
  chat: ImChat,
): (ImUser & { role: 'owner' | 'admin' | 'member' })[] {
  const rank = { owner: 0, admin: 1, member: 2 } as const;
  return state.memberships
    .filter((entry) => entry.chatId === chat.id)
    .flatMap(({ userId, role }) => {
      const user = userId === state.me.id ? { ...state.me, online: true } : userById(state, userId);
      return user === undefined ? [] : [{ ...user, role }];
    })
    .sort(
      (left, right) => rank[left.role] - rank[right.role] || left.name.localeCompare(right.name),
    );
}

export function mutualChats(state: ImState, userId: string): ImChat[] {
  return visibleChats(state).filter(
    (chat) =>
      chat.kind !== 'saved' && chat.myRole !== undefined && chat.memberIds?.includes(userId),
  );
}

export function memberDirectory(state: ImState): ImUser[] {
  const ids = new Set(
    visibleChats(state).flatMap((chat) =>
      chat.kind !== 'saved' && chat.myRole !== undefined ? (chat.memberIds ?? []) : [],
    ),
  );
  return state.users.filter((user) => user.id !== state.me.id && ids.delete(user.id));
}

/** Pinned message of a chat, if any. */
export function pinnedMessage(state: ImState, chatId: string): ImMessage | undefined {
  return state.messages[chatId]?.find((message) => message.pinned === true);
}

/** Reply target of one message. */
export function replyTarget(state: ImState, message: ImMessage): ImMessage | undefined {
  if (message.replyToId === undefined) return undefined;
  return messageById(state, message.chatId, message.replyToId);
}

/** Whether a message came from the signed-in account. */
export function isMine(state: ImState, message: ImMessage): boolean {
  return message.senderId !== '' && message.senderId === state.me.id;
}

/** Group messages into day sections for the conversation scroll. */
export interface ImDaySection {
  key: string;
  label: string;
  messages: ImMessage[];
}

/** Day key used to group messages (local calendar day). */
export function dayKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/** Locale for calendar labels: the host page language, or the platform default. */
function pageLocale(): string | undefined {
  const lang = typeof document === 'undefined' ? '' : (document.documentElement.lang ?? '').trim();
  return lang === '' ? undefined : lang;
}

/** Local clock label HH:mm. */
export function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** "Today" / "Yesterday" / long date for a day section header. */
export function formatDayLabel(iso: string, t: Translate, now = Date.now()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date(now);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diff = Math.round((start - startOfDay) / DAY_MS);
  if (diff === 0) return t('Today');
  if (diff === 1) return t('Yesterday');
  return date.toLocaleDateString(pageLocale(), {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/** Compact relative time for lists: now → 5m → 3h → 2d. */
export function formatRelative(iso: string | undefined, t: Translate, now = Date.now()): string {
  if (iso === undefined || iso === '') return '';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return '';
  const minutes = Math.round((now - parsed) / MINUTE_MS);
  if (minutes < 1) return t('now');
  if (minutes < 60) return t('{count}m', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('{count}h', { count: hours });
  return t('{count}d', { count: Math.floor(hours / 24) });
}

/** Chat-list time: clock today, "Yesterday", weekday this week, short date older. */
export function formatListTime(iso: string | undefined, t: Translate, now = Date.now()): string {
  if (iso === undefined || iso === '') return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  const today = new Date(now);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startOfDay = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfDay) / DAY_MS);
  if (dayDiff === 0) return formatClock(iso);
  if (dayDiff === 1) return t('Yesterday');
  if (dayDiff < 7) return parsed.toLocaleDateString(pageLocale(), { weekday: 'short' });
  return parsed.toLocaleDateString(pageLocale(), { month: '2-digit', day: '2-digit' });
}

/** Presence line for a direct chat header or profile: online / last seen / empty. */
export function presenceText(user: ImUser | undefined, t: Translate, now = Date.now()): string {
  if (user === undefined) return '';
  if (user.online) return t('online');
  if (user.lastSeen !== undefined) {
    return t('last seen {time}', { time: formatRelative(user.lastSeen, t, now) });
  }
  return t('offline');
}

/** Chat header subtitle: presence, member count or subscriber count. */
export function chatPresence(state: ImState, chat: ImChat, t: Translate): string {
  if (chat.kind === 'channel') {
    return t('{count} subscribers', { count: chat.subscriberCount ?? chat.memberCount ?? 0 });
  }
  if (chat.kind === 'group') {
    return t('{count} members', { count: chat.memberCount ?? chat.memberIds?.length ?? 0 });
  }
  return '';
}

/** mm:ss duration for media. */
export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${minutes}:${rest.toString().padStart(2, '0')}`;
}

/** Human file size. */
export function formatBytes(bytes: number): string {
  const safe = Math.max(0, bytes);
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${Math.round(safe / 1024)} KB`;
  if (safe < 1024 * 1024 * 1024) return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
  return `${(safe / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/** Poll outcome numbers used by the poll card. */
export interface ImPollResult {
  total: number;
  max: number;
  percents: Record<string, number>;
}

/** Vote totals and per-option percentages for one poll. */
export function pollResults(poll: ImPoll): ImPollResult {
  const total = poll.options.reduce((sum, option) => sum + option.votes, 0);
  const max = poll.options.reduce((top, option) => Math.max(top, option.votes), 0);
  const percents: Record<string, number> = {};
  for (const option of poll.options) {
    percents[option.id] = total === 0 ? 0 : Math.round((option.votes / total) * 100);
  }
  return { total, max, percents };
}

/** Split plain text into formatting tokens: **bold**, __italic__, `code`, ||spoiler||, links, @mentions. */
export function parseInline(text: string): ImTextToken[] {
  const tokens: ImTextToken[] = [];
  const pattern =
    /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\|\|[^|]+\|\||https?:\/\/[^\s]+|@[A-Za-z0-9_]+)/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > cursor) tokens.push({ type: 'text', text: text.slice(cursor, start) });
    const raw = match[0];
    if (raw.startsWith('**')) tokens.push({ type: 'bold', text: raw.slice(2, -2) });
    else if (raw.startsWith('__')) tokens.push({ type: 'italic', text: raw.slice(2, -2) });
    else if (raw.startsWith('`')) tokens.push({ type: 'code', text: raw.slice(1, -1) });
    else if (raw.startsWith('||')) tokens.push({ type: 'spoiler', text: raw.slice(2, -2) });
    else if (raw.startsWith('@')) tokens.push({ type: 'mention', text: raw });
    else tokens.push({ type: 'link', text: raw, href: raw });
    cursor = start + raw.length;
  }
  if (cursor < text.length) tokens.push({ type: 'text', text: text.slice(cursor) });
  return tokens;
}

/** Media shared in one chat, newest first. */
export function sharedMedia(state: ImState, chatId: string): ImSharedMedia[] {
  const rows: ImSharedMedia[] = [];
  for (const message of chatMessages(state, chatId)) {
    if (message.content.type === 'photo') {
      for (const media of message.content.media) {
        rows.push({ messageId: message.id, media, caption: message.content.caption });
      }
    } else if (message.content.type === 'video') {
      rows.push({
        messageId: message.id,
        media: message.content.media,
        caption: message.content.caption,
      });
    }
  }
  return rows.reverse();
}

/** Files shared in one chat, newest first. */
export function sharedFiles(state: ImState, chatId: string): ImSharedFile[] {
  const rows: ImSharedFile[] = [];
  for (const message of chatMessages(state, chatId)) {
    if (message.content.type !== 'file') continue;
    rows.push({
      messageId: message.id,
      name: message.content.name,
      sizeBytes: message.content.sizeBytes,
      ext: message.content.ext,
      createdAt: message.createdAt,
    });
  }
  return rows.reverse();
}

/** Links shared in one chat, newest first. */
export function sharedLinks(state: ImState, chatId: string): ImSharedLink[] {
  const rows: ImSharedLink[] = [];
  for (const message of chatMessages(state, chatId)) {
    if (message.content.type === 'link') {
      rows.push({
        messageId: message.id,
        link: {
          url: message.content.url,
          title: message.content.title,
          site: message.content.site,
          description: message.content.description,
          emoji: message.content.emoji,
        },
        createdAt: message.createdAt,
      });
    }
  }
  return rows.reverse();
}

/** Voice and audio rows shared in one chat, newest first. */
export function sharedVoice(state: ImState, chatId: string): ImSharedVoice[] {
  const rows: ImSharedVoice[] = [];
  for (const message of chatMessages(state, chatId)) {
    const content = message.content;
    if (content.type === 'voice') {
      rows.push({
        messageId: message.id,
        title: 'Voice message',
        durationSec: content.durationSec,
        createdAt: message.createdAt,
      });
    } else if (content.type === 'audio') {
      rows.push({
        messageId: message.id,
        title: content.title,
        durationSec: content.durationSec,
        createdAt: message.createdAt,
      });
    }
  }
  return rows.reverse();
}

/** Filter a content body for the global search tabs. */
export function contentMatchesFilter(content: ImContent, filter: string): boolean {
  if (filter === 'chats' || filter === 'messages' || filter === '') return content.type === 'text';
  if (filter === 'media') return content.type === 'photo' || content.type === 'video';
  if (filter === 'files') return content.type === 'file';
  if (filter === 'links') return content.type === 'link';
  if (filter === 'music') return content.type === 'audio';
  if (filter === 'voice') return content.type === 'voice';
  return true;
}

/** Text used to match one content body in search. */
export function searchableText(state: ImState, content: ImContent): string {
  switch (content.type) {
    case 'text':
      return content.text;
    case 'photo':
    case 'video':
      return content.caption ?? '';
    case 'voice':
      return 'Voice message';
    case 'audio':
      return `${content.title} ${content.performer ?? ''}`;
    case 'file':
      return content.name;
    case 'sticker':
    case 'gif':
      return content.label ?? content.emoji;
    case 'poll': {
      const poll = state.polls[content.pollId];
      return poll === undefined
        ? ''
        : `${poll.question} ${poll.options.map((o) => o.text).join(' ')}`;
    }
    case 'link':
      return `${content.title} ${content.description ?? ''} ${content.url}`;
    case 'location':
      return `${content.title} ${content.address}`;
    case 'contact': {
      const user = userById(state, content.userId);
      return user === undefined ? '' : user.name;
    }
    case 'service':
      return content.text;
    default:
      return '';
  }
}

/** Message hits for global search, newest first. */
export function searchMessages(state: ImState, query: string, filter = 'messages'): ImMessageHit[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [];
  const hits: ImMessageHit[] = [];
  for (const [chatId, messages] of Object.entries(state.messages)) {
    for (const message of messages) {
      if (!contentMatchesFilter(message.content, filter)) continue;
      const text = searchableText(state, message.content);
      if (!text.toLowerCase().includes(needle)) continue;
      hits.push({
        chatId,
        messageId: message.id,
        createdAt: message.createdAt,
        senderName: message.senderId === '' ? '' : userName(state, message.senderId),
        text,
      });
    }
  }
  return hits.sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
}

/** Users matching a contact query. */
export function searchUsers(state: ImState, query: string): ImUser[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [];
  return memberDirectory(state).filter(
    (user) =>
      user.name.toLowerCase().includes(needle) ||
      (user.username !== undefined && user.username.toLowerCase().includes(needle)),
  );
}

/** Members grouped by first letter for the directory. */
export interface ImUserSection {
  key: string;
  users: ImUser[];
}

/** Group contact users into A–Z sections, plus a `#` bucket for other scripts. */
export function groupUsersByLetter(users: ImUser[]): ImUserSection[] {
  const buckets = new Map<string, ImUser[]>();
  for (const user of users) {
    const first = user.name.trim().charAt(0).toUpperCase();
    const letter = /[A-Z]/.test(first) ? first : '#';
    const bucket = buckets.get(letter);
    if (bucket === undefined) buckets.set(letter, [user]);
    else bucket.push(user);
  }
  return [...buckets.entries()]
    .sort(([left], [right]) => {
      if (left === '#') return 1;
      if (right === '#') return -1;
      return left.localeCompare(right);
    })
    .map(([key, bucketUsers]) => ({
      key,
      users: [...bucketUsers].sort((left, right) => left.name.localeCompare(right.name)),
    }));
}

/** Stories ordered for the strip: the signed-in account first, then unseen, then recency. */
export function sortStories(state: ImState, stories: ImStory[]): ImStory[] {
  return [...stories].sort((left, right) => {
    const mine = Number(right.userId === state.me.id) - Number(left.userId === state.me.id);
    if (mine !== 0) return mine;
    const leftSeen = left.items.every((item) => item.seen);
    const rightSeen = right.items.every((item) => item.seen);
    const seen = Number(leftSeen) - Number(rightSeen);
    if (seen !== 0) return seen;
    return Date.parse(right.items[0]?.createdAt ?? '') - Date.parse(left.items[0]?.createdAt ?? '');
  });
}

/** The signed-in account's own story, when it has one. */
export function myStory(state: ImState): ImStory | undefined {
  return state.stories.find((story) => story.userId === state.me.id);
}

/** Story id of one user, if any. */
export function storyOfUser(state: ImState, userId: string): ImStory | undefined {
  return state.stories.find((story) => story.userId === userId);
}

/** Kind label of a chat used by contact/creation sheets. */
export function chatKindLabel(kind: ImChatKind, t: Translate): string {
  switch (kind) {
    case 'group':
      return t('Group');
    case 'channel':
      return t('Channel');
    case 'saved':
      return t('Saved Messages');
    default:
      return kind;
  }
}

/** Build a new outgoing message with a deterministic id supplied by the caller. */
export function newMessage(params: {
  chatId: string;
  senderId: string;
  content: ImContent;
  replyToId?: string;
  forwardedFrom?: string;
  delivery?: ImMessage['delivery'];
  id?: string;
  at?: string;
}): ImMessage {
  return {
    id: params.id ?? localId('msg'),
    chatId: params.chatId,
    senderId: params.senderId,
    createdAt: params.at ?? nowIso(),
    content: params.content,
    ...(params.replyToId === undefined ? {} : { replyToId: params.replyToId }),
    ...(params.forwardedFrom === undefined ? {} : { forwardedFrom: params.forwardedFrom }),
    ...(params.delivery === undefined ? {} : { delivery: params.delivery }),
  };
}
