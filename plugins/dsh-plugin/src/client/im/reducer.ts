/** Project a shared snapshot and apply panel-local actions. */
import type { ImAction } from './actions.js';
import type {
  ImBootstrap,
  ImChat,
  ImFolder,
  ImMessage,
  ImPoll,
  ImSettings,
  ImState,
  ImStory,
} from './types.js';

/** Default local preferences for a fresh profile. */
export const DEFAULT_SETTINGS: ImSettings = {
  groupNotifications: true,
  channelNotifications: true,
  inAppPreview: true,
  inAppSounds: true,
  saveToGallery: true,
  autoDownload: 'wifi',
  textSize: 100,
  wallpaper: 'plain',
  corners: 'default',
};

/** A neutral built-in folder list when the bootstrap ships none (real Host). */
const FALLBACK_FOLDERS: ImFolder[] = [
  { id: 'all', name: 'All chats', builtin: true },
  { id: 'unread', name: 'Unread', builtin: true, unreadOnly: true },
  { id: 'groups', name: 'Groups', builtin: true, kinds: ['group'] },
  { id: 'channels', name: 'Channels', builtin: true, kinds: ['channel'] },
];

/** The signed-in account when no community bootstrap was delivered. */
function fallbackMe(me?: Partial<ImState['me']>): ImState['me'] {
  return {
    id: me?.id ?? 'me',
    name: me?.name ?? 'You',
    username: me?.username ?? 'you',
    phone: me?.phone ?? '',
    bio: me?.bio ?? '',
    color: me?.color ?? 'var(--dsw-alias-button-primary-fill)',
  };
}

function isSupported(kind: string): boolean {
  return kind === 'group' || kind === 'channel' || kind === 'saved';
}

function normalizeFolders(folders: ImFolder[]): ImFolder[] {
  const supported = folders.flatMap((folder) => {
    if (folder.kinds === undefined || folder.kinds.length === 0) return [folder];
    const kinds = folder.kinds.filter(isSupported);
    return kinds.length === 0 ? [] : [{ ...folder, kinds }];
  });
  return supported.length === 0 ? FALLBACK_FOLDERS : supported;
}

/** Normalize old or absent payloads before any screen sees them. */
export function createImState(
  bootstrap?: ImBootstrap | null,
  me?: Partial<ImState['me']>,
): ImState {
  const rooms = (bootstrap?.chats ?? []).filter((chat) => isSupported(chat.kind));
  const roomsById = new Map(rooms.map((chat) => [chat.id, chat]));
  const account = { ...fallbackMe(me), ...bootstrap?.me };
  const memberships = (bootstrap?.memberships ?? []).filter(({ chatId }) => roomsById.has(chatId));
  const chats = rooms.map((chat): ImChat => {
    const personal = bootstrap?.personal?.[chat.id];
    const active = memberships.filter(({ chatId }) => chatId === chat.id);
    return {
      ...chat,
      memberIds: active.map(({ userId }) => userId),
      myRole: active.find(({ userId }) => userId === account.id)?.role,
      pinned: personal?.pinned ?? chat.pinned,
      muted: personal?.muted ?? chat.muted,
      hidden: personal?.hidden === true,
      archived: chat.sharedArchived === true || (personal?.archived ?? chat.archived) === true,
    };
  });
  const messages = Object.fromEntries(
    chats
      .filter((chat) => chat.hidden !== true)
      .map((chat) => {
        const hidden = new Set(bootstrap?.personal?.[chat.id]?.hiddenMessageIds);
        return [
          chat.id,
          (bootstrap?.messages[chat.id] ?? []).filter((message) => !hidden.has(message.id)),
        ];
      }),
  );
  const claimed = new Set<string>();
  const communities = (bootstrap?.communities ?? []).map((community) => ({
    ...community,
    chatIds: community.chatIds.filter((id) => {
      const room = roomsById.get(id);
      if (claimed.has(id) || room === undefined || room.kind === 'saved') return false;
      claimed.add(id);
      return true;
    }),
  }));
  return {
    me: account,
    users: bootstrap?.users ?? [],
    chats,
    messages,
    memberships,
    polls: bootstrap?.polls ?? {},
    stories: bootstrap?.stories ?? [],
    folders: normalizeFolders(bootstrap?.folders ?? []),
    communities,
    stickerPacks: bootstrap?.stickerPacks ?? [],
    gifs: bootstrap?.gifs ?? [],
    recentSearches: bootstrap?.recentSearches ?? [],
    permissions: bootstrap?.permissions ?? { credentialValid: false, createPackages: [] },
    audit: bootstrap?.audit ?? [],
    discovery: bootstrap?.discovery,
    drafts: {},
    settings: { ...DEFAULT_SETTINGS },
    blockedUsers: [],
    readOverrides: {},
    reactionOverrides: {},
    pollOverrides: {},
  };
}

/** Apply a read-back while retaining preferences and drafts for this account. */
function applySnapshot(
  state: ImState,
  bootstrap: ImBootstrap | null,
  me?: Partial<ImState['me']>,
): ImState {
  const next = createImState(bootstrap, me);
  if (bootstrap === null || state.me.id !== next.me.id) return next;
  const lastIds = new Map(
    Object.entries(next.messages).map(([id, messages]) => [id, messages.at(-1)?.id]),
  );
  const readOverrides = Object.fromEntries(
    Object.entries(state.readOverrides).filter(
      ([id, value]) => lastIds.has(id) && lastIds.get(id) === value.lastId,
    ),
  );
  const reactionOverrides: ImState['reactionOverrides'] = {};
  const messages = Object.fromEntries(
    Object.entries(next.messages).map(([id, entries]) => [
      id,
      entries.map((message) => {
        const reactions = state.reactionOverrides[message.id];
        if (reactions === undefined) return message;
        reactionOverrides[message.id] = reactions;
        return { ...message, reactions };
      }),
    ]),
  );
  const pollOverrides = Object.fromEntries(
    Object.entries(state.pollOverrides).filter(([id]) => next.polls[id] !== undefined),
  );
  return {
    ...next,
    me: state.me,
    chats: next.chats.map((chat) => {
      const read = readOverrides[chat.id];
      return read === undefined
        ? chat
        : { ...chat, unreadCount: 0, manuallyUnread: read.manuallyUnread };
    }),
    messages,
    polls: { ...next.polls, ...pollOverrides },
    stories: state.stories,
    folders: state.folders,
    recentSearches: state.recentSearches,
    drafts: state.drafts,
    settings: state.settings,
    blockedUsers: state.blockedUsers,
    readOverrides,
    reactionOverrides,
    pollOverrides,
  };
}

/** Toggle one emoji reaction group on one message. */
function toggleReaction(message: ImMessage, emoji: string): ImMessage {
  const reactions = message.reactions ?? [];
  const existing = reactions.find((reaction) => reaction.emoji === emoji);
  if (existing === undefined) {
    return { ...message, reactions: [...reactions, { emoji, count: 1, mine: true }] };
  }
  if (existing.mine === true) {
    const count = existing.count - 1;
    const next =
      count <= 0
        ? reactions.filter((reaction) => reaction.emoji !== emoji)
        : reactions.map((r) => (r.emoji === emoji ? { ...r, count, mine: false } : r));
    return { ...message, reactions: next };
  }
  return {
    ...message,
    reactions: reactions.map((reaction) =>
      reaction.emoji === emoji ? { ...reaction, count: reaction.count + 1, mine: true } : reaction,
    ),
  };
}

/** Toggle one vote in a poll and keep the option counters consistent. */
export function applyVote(poll: ImPoll, optionId: string): ImPoll {
  const option = poll.options.find((entry) => entry.id === optionId);
  if (option === undefined || poll.closed === true) return poll;
  const mine = poll.myVotes.includes(optionId);
  const options = poll.options.map((entry) => {
    if (entry.id !== optionId) return entry;
    return { ...entry, votes: Math.max(0, entry.votes + (mine ? -1 : 1)) };
  });
  if (poll.quiz) {
    return { ...poll, options, myVotes: mine ? [] : [optionId] };
  }
  if (poll.multiple) {
    return {
      ...poll,
      options,
      myVotes: mine ? poll.myVotes.filter((id) => id !== optionId) : [...poll.myVotes, optionId],
    };
  }
  if (mine) return { ...poll, options, myVotes: [] };
  const previous = poll.myVotes[0];
  const adjusted =
    previous === undefined
      ? options
      : options.map((entry) =>
          entry.id === previous ? { ...entry, votes: Math.max(0, entry.votes - 1) } : entry,
        );
  return { ...poll, options: adjusted, myVotes: [optionId] };
}

/** Mark every slide of one story as seen. */
function seeStory(stories: ImStory[], storyId: string, itemId?: string): ImStory[] {
  return stories.map((story) => {
    if (story.id !== storyId) return story;
    return {
      ...story,
      items: story.items.map((item) =>
        itemId === undefined || item.id === itemId ? { ...item, seen: true } : item,
      ),
    };
  });
}

export function imReducer(state: ImState, action: ImAction): ImState {
  switch (action.type) {
    case 'snapshot':
      return applySnapshot(state, action.bootstrap, action.me);
    case 'message-sent': {
      if (state.drafts[action.chatId] !== action.draft) return state;
      return { ...state, drafts: { ...state.drafts, [action.chatId]: '' } };
    }
    case 'react': {
      const messages = state.messages[action.chatId] ?? [];
      const message = messages.find(({ id }) => id === action.messageId);
      if (message === undefined) return state;
      const updated = toggleReaction(message, action.emoji);
      return {
        ...state,
        messages: {
          ...state.messages,
          [action.chatId]: messages.map((entry) => (entry === message ? updated : entry)),
        },
        reactionOverrides: { ...state.reactionOverrides, [message.id]: updated.reactions ?? [] },
      };
    }
    case 'vote': {
      const poll = state.polls[action.pollId];
      if (poll === undefined) return state;
      const updated = applyVote(poll, action.optionId);
      return {
        ...state,
        polls: { ...state.polls, [poll.id]: updated },
        pollOverrides: { ...state.pollOverrides, [poll.id]: updated },
      };
    }
    case 'set-draft':
      return { ...state, drafts: { ...state.drafts, [action.chatId]: action.text } };
    case 'read':
    case 'mark-unread': {
      if (!state.chats.some(({ id }) => id === action.chatId)) return state;
      const manuallyUnread = action.type === 'mark-unread';
      return {
        ...state,
        chats: state.chats.map((chat) =>
          chat.id === action.chatId ? { ...chat, unreadCount: 0, manuallyUnread } : chat,
        ),
        readOverrides: {
          ...state.readOverrides,
          [action.chatId]: { lastId: state.messages[action.chatId]?.at(-1)?.id, manuallyUnread },
        },
      };
    }
    case 'see-story': {
      return { ...state, stories: seeStory(state.stories, action.storyId, action.itemId) };
    }
    case 'add-story': {
      const existing = state.stories.find((story) => story.userId === state.me.id);
      if (existing === undefined) {
        return {
          ...state,
          stories: [
            { id: `story-${state.me.id}`, userId: state.me.id, items: [action.item] },
            ...state.stories,
          ],
        };
      }
      return {
        ...state,
        stories: state.stories.map((story) =>
          story.id === existing.id ? { ...story, items: [action.item, ...story.items] } : story,
        ),
      };
    }
    case 'delete-story': {
      return {
        ...state,
        stories: state.stories.filter((story) => story.id !== action.storyId),
      };
    }
    case 'set-profile': {
      return { ...state, me: { ...state.me, ...action.draft } };
    }
    case 'create-folder': {
      return { ...state, folders: [...state.folders, action.folder] };
    }
    case 'update-folder': {
      return {
        ...state,
        folders: state.folders.map((folder) =>
          folder.id === action.folder.id ? { ...folder, ...action.folder } : folder,
        ),
      };
    }
    case 'delete-folder': {
      return { ...state, folders: state.folders.filter((folder) => folder.id !== action.folderId) };
    }
    case 'set-setting': {
      return {
        ...state,
        settings: { ...state.settings, [action.key]: action.value } as ImState['settings'],
      };
    }
    case 'block-user': {
      const blocked = new Set(state.blockedUsers);
      if (action.blocked) blocked.add(action.userId);
      else blocked.delete(action.userId);
      return { ...state, blockedUsers: [...blocked] };
    }
    case 'remember-search': {
      const query = action.query.trim();
      if (query === '') return state;
      const seen = new Set([query, ...state.recentSearches.map((entry) => entry.trim())]);
      return {
        ...state,
        recentSearches: [...seen].filter((entry) => entry !== '').slice(0, 8),
      };
    }
    case 'clear-search-history': {
      return { ...state, recentSearches: [] };
    }
    default: {
      return state;
    }
  }
}
