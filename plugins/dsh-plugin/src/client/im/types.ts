/**
 * Community-IM domain model for the experience-first MVP.
 *
 * The panel's IM surface is a client for a federated community: conversations,
 * communities and settings. The current view arrives as one optional payload
 * (`StatusPayload.community`), which the developer preview answers from
 * `src/client/mock/` and the community-enabled Host. Screens also work with
 * capability-plane data alone.
 *
 * Times are ISO-8601 strings in UTC. Identifiers are opaque strings; the UI
 * never parses them. Mock media is described by gradients and emoji rather than
 * binary assets, so the preview stays one self-contained script and the mock
 * dataset never ships in `client.js`.
 * @module
 */

import type { DraftPart } from './composer/draft.js';
import type { ImDiscovery } from './discovery.js';

/** ISO-8601 instant as delivered by the Host/mock. */
export type ImIsoTime = string;

/** Conversation kinds a community client renders differently. */
export type ImChatKind = 'group' | 'channel' | 'saved';
export type ImRoomKind = Exclude<ImChatKind, 'saved'>;

export type ImFavoriteKind = 'community' | ImRoomKind | 'user';

export interface ImFavorite {
  id: string;
  kind: ImFavoriteKind;
  title: string;
  site: string;
}

/** Role of a member inside a chat or community. */
export type ImRole = 'owner' | 'admin' | 'member';

/** One community member's profile. Roles are scoped to a membership. */
export interface ImUser {
  id: string;
  name: string;
  avatarUrl?: string;
  site?: string;
  /** `@name` handle, shown on profile pages. */
  username?: string;
  phone?: string;
  bio?: string;
  /** Content avatar colour, not a theme colour: user content owns its palette. */
  color: string;
  online: boolean;
  /** ISO instant of the last visit; ignored for online users. */
  lastSeen?: ImIsoTime;
  verified?: boolean;
}

export interface ImMembership {
  chatId: string;
  userId: string;
  role: ImRole;
}

export interface ImServicePackage {
  id: string;
  title: string;
  site?: string;
}

export interface ImPermissions {
  credentialValid: boolean;
  createPackages: ImServicePackage[];
}

export interface ImAuditEntry {
  id: string;
  actorId: string;
  actorName: string;
  at: ImIsoTime;
  packageId: string;
  communityId?: string;
  chatId: string;
  chatTitle: string;
  action: string;
}

/** User-scoped overrides returned alongside the shared snapshot. */
export interface ImPersonalChat {
  pinned?: boolean;
  muted?: boolean;
  archived?: boolean;
  hidden?: boolean;
  hiddenMessageIds?: string[];
}

/** The signed-in account. */
export interface ImMe {
  id: string;
  name: string;
  avatarUrl?: string;
  username: string;
  bio: string;
  color: string;
}

/**
 * Mock media descriptor: a gradient placeholder with an emoji/label, so the
 * preview needs no image files. `from`/`to` are user-content colours.
 */
export interface ImMedia {
  id: string;
  kind: 'photo' | 'video';
  gradient: [string, string];
  emoji?: string;
  label?: string;
  width?: number;
  height?: number;
  durationSec?: number;
}

/** Link preview card. */
export interface ImLinkPreview {
  url: string;
  title: string;
  site: string;
  description?: string;
  emoji?: string;
}

/** Message body variants the UI renders. */
export type ImContent =
  | { type: 'text'; text: string; preview?: ImLinkPreview }
  | { type: 'photo'; media: ImMedia[]; caption?: string }
  | { type: 'video'; media: ImMedia; durationSec: number; caption?: string }
  | { type: 'voice'; durationSec: number; waveform: number[] }
  | { type: 'audio'; title: string; performer?: string; durationSec: number }
  | { type: 'file'; name: string; sizeBytes: number; ext: string }
  | { type: 'sticker'; emoji: string; label?: string }
  | { type: 'gif'; emoji: string; label?: string }
  | { type: 'poll'; pollId: string }
  | { type: 'link'; url: string; title: string; site: string; description?: string; emoji?: string }
  | { type: 'location'; title: string; address: string; gradient: [string, string] }
  | { type: 'contact'; userId: string }
  | { type: 'service'; text: string; emoji?: string };

/** One emoji reaction group on a message. */
export interface ImReaction {
  emoji: string;
  count: number;
  /** Whether the signed-in account added this reaction. */
  mine?: boolean;
}

/** Delivery state of an outgoing message. */
export type ImDelivery = 'sent' | 'delivered' | 'read';

/** One message in a conversation. */
export interface ImMessage {
  id: string;
  chatId: string;
  /** Sender user id; empty for channel posts and service rows. */
  senderId: string;
  createdAt: ImIsoTime;
  editedAt?: ImIsoTime;
  /** Id of the message this one replies to. */
  replyToId?: string;
  /** Forwarded-from label, e.g. the original author's name. */
  forwardedFrom?: string;
  content: ImContent;
  attachments?: ImAttachment[];
  reactions?: ImReaction[];
  /** View counter for channel posts. */
  views?: number;
  /** Outgoing messages only. */
  delivery?: ImDelivery;
  /** Pinned in its conversation. */
  pinned?: boolean;
  /** Number of unread replies in a thread; 0/absent hides the thread row. */
  replies?: number;
}

export interface ImAttachment {
  id: string;
  name: string;
  kind: 'image' | 'audio' | 'video' | 'file';
  size: number;
  url: string;
}

/** One poll (or quiz) referenced by a `poll` message. */
export interface ImPollOption {
  id: string;
  text: string;
  votes: number;
}

/** Poll state; votes are user content and always non-negative. */
export interface ImPoll {
  id: string;
  question: string;
  options: ImPollOption[];
  multiple: boolean;
  anonymous: boolean;
  quiz: boolean;
  correctOptionId?: string;
  /** Option ids chosen by the signed-in account. */
  myVotes: string[];
  closed?: boolean;
}

/** Chat-folder definition; folders are chat-list filters. */
export interface ImFolder {
  id: string;
  name: string;
  emoji?: string;
  /** Restrict to these chat kinds; empty/absent means every kind. */
  kinds?: ImChatKind[];
  /** Only chats with unread messages. */
  unreadOnly?: boolean;
  /** Folders that came with the bootstrap cannot be renamed/deleted. */
  builtin?: boolean;
}

/** A community that groups several chats under one hub. */
export interface ImCommunity {
  id: string;
  /** Canonical site of a community joined through discovery. */
  site?: string;
  packageId: string;
  title: string;
  description: string;
  color: string;
  memberCount: number;
  ownerId: string;
  /** Chat ids linked to the community, in hub order. */
  chatIds: string[];
  isMember: boolean;
  /** Whether the signed-in account may add chats (admin/owner). */
  canAddChats: boolean;
  version?: number;
  canManage?: boolean;
  canManageRooms?: boolean;
  publicUrl?: string;
  listed?: boolean;
  joinPolicy?: 'open' | 'invite';
}

/** A previously seen heading with no active membership or navigation target. */
export type ImOfflineCommunity = Pick<ImCommunity, 'id' | 'title' | 'color'>;

/** One conversation. */
export interface ImChat {
  id: string;
  kind: ImChatKind;
  title?: string;
  /** Shared rooms belong to a service package. */
  packageId?: string;
  site?: string;
  version?: number;
  allowedActions?: {
    send: boolean;
    manage: boolean;
    announce: boolean;
    role: boolean;
    leave: boolean;
  };
  mediaEnabled?: boolean;
  interactions?: boolean;
  anchoredHistory?: boolean;
  governance?: boolean;
  avatarVersion?: number;
  avatarUrl?: string;
  pinnedMessageId?: string;
  color: string;
  verified?: boolean;
  /** Derived when the client applies a snapshot. */
  memberIds?: string[];
  myRole?: ImRole;
  /** Public rooms can be discovered and joined by non-members. */
  isPublic?: boolean;
  canJoin?: boolean;
  /** Disclosed only to authorized operators of this room. */
  bannedUserIds?: string[];
  memberCandidates?: ImUser[];
  memberCount?: number;
  subscriberCount?: number;
  description?: string;
  inviteLink?: string;
  pinned?: boolean;
  muted?: boolean;
  archived?: boolean;
  hidden?: boolean;
  sharedArchived?: boolean;
  slowmodeSeconds?: number;
  /** Server-side unread counter. */
  unreadCount?: number;
  /** The user marked the chat unread even though nothing arrived. */
  manuallyUnread?: boolean;
  /** Ids of custom folders this chat appears in. */
  folderIds?: string[];
  createdAt?: ImIsoTime;
}

/** Sticker pack offered by the composer panel; emoji glyphs stand in for art. */
export interface ImStickerPack {
  id: string;
  name: string;
  emoji: string[];
}

/** GIF picker entries: a gradient tile and an emoji glyph. */
export interface ImGif {
  id: string;
  emoji: string;
  label: string;
  gradient: [string, string];
}

/** Client-side notification/media preferences; local only in the MVP. */
export interface ImSettings {
  groupNotifications: boolean;
  channelNotifications: boolean;
  inAppPreview: boolean;
  inAppSounds: boolean;
  saveToGallery: boolean;
  autoDownload: 'always' | 'wifi' | 'never';
  /** Chat text scale in percent (100 = host type scale). */
  textSize: number;
  /** Chat-wallpaper id; the actual value is resolved by the panel stylesheet. */
  wallpaper: 'plain' | 'dots' | 'grid';
  /** Message corner radius preset. */
  corners: 'default' | 'round' | 'square';
}

/**
 * One optional Host payload carrying the whole community client state.
 *
 * A Host with community support disabled omits this field.
 */
export interface ImBootstrap {
  me: ImMe;
  users: ImUser[];
  chats: ImChat[];
  memberships: ImMembership[];
  /** Message history keyed by chat id, oldest first. */
  messages: Record<string, ImMessage[]>;
  polls: Record<string, ImPoll>;
  folders: ImFolder[];
  communities: ImCommunity[];
  offlineCommunities?: ImOfflineCommunity[];
  stickerPacks: ImStickerPack[];
  gifs: ImGif[];
  recentSearches: string[];
  permissions?: ImPermissions;
  servicePackages?: (ImServicePackage & {
    /** Site ID shown to the owner, for matching the bootstrap command result. */
    packageId?: string;
    owner: boolean;
    operator: boolean;
    state: 'active' | 'paused' | 'retired';
    version: number;
  })[];
  personal?: Record<string, ImPersonalChat>;
  audit?: ImAuditEntry[];
  discovery?: ImDiscovery;
  features?: { version: 1 };
  /** Available when the Host can persist favorites in this profile. */
  favorites?: ImFavorite[];
  page?: ImResourcePage;
  local?: ImLocalPreferences;
}

export interface ImLocalPreferences {
  drafts: Record<string, string>;
  folders: ImFolder[];
  recentSearches: string[];
  settings: ImSettings;
  blockedUsers: string[];
}
export type ImResourcePage =
  | {
      view: 'messages';
      ref: string;
      items: ImMessage[];
      users: ImUser[];
      polls?: Record<string, ImPoll>;
      next?: string;
    }
  | { view: 'members'; ref: string; items: (ImUser & { role: ImRole })[]; next?: string }
  | { view: 'directory'; ref: string; items: ImUser[]; next?: string }
  | { view: 'member'; ref: string; user: ImUser; items: string[]; next?: string }
  | { view: 'audit'; ref: string; items: ImAuditEntry[]; next?: string };

/** Editable profile fields of the signed-in account. */
export type ImProfileDraft = Pick<ImMe, 'name' | 'username' | 'bio'>;

/** Projected snapshot and panel-local state. */
export interface ImState extends Omit<ImBootstrap, 'permissions' | 'personal' | 'audit'> {
  permissions: ImPermissions;
  audit: ImAuditEntry[];
  /** Local read and marked-unread state, anchored to the last message seen. */
  readOverrides: Record<string, { lastId: string | undefined; manuallyUnread: boolean }>;
  reactionOverrides: Record<string, ImReaction[]>;
  pollOverrides: Record<string, ImPoll>;
  /** Ordered, in-memory composer drafts. Only text is persisted in Host preferences. */
  drafts: Record<string, DraftPart[]>;
  settings: ImSettings;
  blockedUsers: string[];
}
