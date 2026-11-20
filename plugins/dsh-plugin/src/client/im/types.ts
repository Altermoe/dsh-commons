/**
 * Community-IM domain model for the experience-first MVP.
 *
 * The panel's IM surface is a client for a federated community: conversations,
 * communities, stories, calls and settings. There is no IM backend in the MVP:
 * the whole dataset arrives from the Host as one optional bootstrap payload
 * (`StatusPayload.community`), which the developer preview answers from
 * `src/client/mock/`. The real Host does not send it yet, so every screen must
 * keep working with the capability-plane data alone (empty community).
 *
 * Times are ISO-8601 strings in UTC. Identifiers are opaque strings; the UI
 * never parses them. Mock media is described by gradients and emoji rather than
 * binary assets, so the preview stays one self-contained script and the mock
 * dataset never ships in `client.js`.
 * @module
 */

/** ISO-8601 instant as delivered by the Host/mock. */
export type ImIsoTime = string;

/** Conversation kinds a community client renders differently. */
export type ImChatKind = 'dm' | 'bot' | 'group' | 'channel' | 'community' | 'saved';

/** Role of a member inside a chat or community. */
export type ImRole = 'owner' | 'admin' | 'member' | 'bot' | 'subscriber';

/** One community member/contact. */
export interface ImUser {
  id: string;
  name: string;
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
  role?: ImRole;
  isContact?: boolean;
}

/** The signed-in account. */
export interface ImMe {
  id: string;
  name: string;
  username: string;
  phone: string;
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

/** One story slide. */
export interface ImStoryItem {
  id: string;
  gradient: [string, string];
  emoji?: string;
  caption?: string;
  createdAt: ImIsoTime;
  viewers: number;
  /** Whether the signed-in account has seen this slide. */
  seen: boolean;
}

/** All slides of one user's story, in playback order. */
export interface ImStory {
  id: string;
  userId: string;
  items: ImStoryItem[];
}

/** Call-history direction and outcome. */
export type ImCallDirection = 'incoming' | 'outgoing' | 'missed';

/** One call-log record. */
export interface ImCall {
  id: string;
  userId: string;
  kind: 'voice' | 'video';
  direction: ImCallDirection;
  at: ImIsoTime;
  /** Talk time in seconds; absent for missed/declined calls. */
  durationSec?: number;
  /** The signed-in account missed this call. */
  missed?: boolean;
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
}

/** One conversation. */
export interface ImChat {
  id: string;
  kind: ImChatKind;
  /** Display title; required except for direct chats, which use the peer name. */
  title?: string;
  /** Peer of a direct/bot chat. */
  userId?: string;
  color: string;
  verified?: boolean;
  /** Group/channel/community member ids. */
  memberIds?: string[];
  memberCount?: number;
  subscriberCount?: number;
  description?: string;
  inviteLink?: string;
  /** Linked community, when this chat belongs to one. */
  communityId?: string;
  pinned?: boolean;
  muted?: boolean;
  archived?: boolean;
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
  privateNotifications: boolean;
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
 * The MVP has no IM backend: `StatusPayload.community` is answered by the
 * preview transport only. A real Host omits it and the client shows the
 * capability-plane surfaces with empty community states.
 */
export interface ImBootstrap {
  me: ImMe;
  users: ImUser[];
  chats: ImChat[];
  /** Message history keyed by chat id, oldest first. */
  messages: Record<string, ImMessage[]>;
  polls: Record<string, ImPoll>;
  stories: ImStory[];
  calls: ImCall[];
  folders: ImFolder[];
  communities: ImCommunity[];
  stickerPacks: ImStickerPack[];
  gifs: ImGif[];
  recentSearches: string[];
}

/** Editable profile fields of the signed-in account. */
export type ImProfileDraft = Pick<ImMe, 'name' | 'username' | 'bio' | 'color'>;

/** Client state derived from one bootstrap; all mutations are local in the MVP. */
export interface ImState {
  me: ImMe;
  users: ImUser[];
  chats: ImChat[];
  messages: Record<string, ImMessage[]>;
  polls: Record<string, ImPoll>;
  stories: ImStory[];
  calls: ImCall[];
  folders: ImFolder[];
  communities: ImCommunity[];
  stickerPacks: ImStickerPack[];
  gifs: ImGif[];
  recentSearches: string[];
  /** Per-chat unsent composer text. */
  drafts: Record<string, string>;
  settings: ImSettings;
  blockedUsers: string[];
}
