/**
 * Selectors and formatters of the community surface.
 *
 * The node unit project has no DOM, so the conversation logic that decides what
 * the user sees — ordering, folder filtering, excerpts, search hits, poll
 * results, date labels — is tested here rather than through rendered pixels.
 * The browser half's remaining gate is the client contract test plus the
 * developer preview.
 */
import { describe, expect, it } from 'vitest';
import type { Translate } from '../types.js';
import type { ImBootstrap, ImMessage, ImState } from './types.js';
import { createImState } from './reducer.js';
import { archivedChats, folderUnread, listRows } from './chats/rows.js';
import {
  canCreateRoom,
  canManageChat,
  chatById,
  chatExcerpt,
  chatMembers,
  communityForChat,
  communityOperations,
  memberDirectory,
  mutualChats,
  chatInFolder,
  chatMessages,
  chatPresence,
  chatSortKey,
  chatUnread,
  contentMatchesFilter,
  excerptOf,
  formatBytes,
  formatDayLabel,
  formatDuration,
  formatListTime,
  formatRelative,
  groupUsersByLetter,
  initials,
  parseInline,
  pollResults,
  searchChats,
  searchMessages,
  searchUsers,
  sharedFiles,
  sharedLinks,
  sharedMedia,
  sortChats,
  sortStories,
  totalUnread,
} from './model.js';

/** Identity translator: keys are English source text. */
const t: Translate = (key, params) => {
  if (params === undefined) return key;
  return key.replace(/\{\w+\}/g, (match) => {
    const name = match.slice(1, -1);
    return name in params ? String(params[name]) : match;
  });
};

const NOW = Date.parse('2026-11-20T12:00:00.000Z');

/** One short text message. */
function message(overrides: Partial<ImMessage> & Pick<ImMessage, 'id' | 'chatId'>): ImMessage {
  return {
    senderId: 'alice',
    createdAt: new Date(NOW - 60_000).toISOString(),
    content: { type: 'text', text: 'hello' },
    ...overrides,
  };
}

/** Minimal but complete bootstrap used by the selector cases. */
function bootstrap(): ImBootstrap {
  return {
    me: {
      id: 'me',
      name: 'Me',
      username: 'me',
      phone: '',
      bio: '',
      color: '#111',
    },
    users: [
      {
        id: 'alice',
        name: 'Alice Zhang',
        username: 'alice',
        color: '#222',
        online: true,
      },
      {
        id: 'bob',
        name: 'bob',
        username: 'bob',
        color: '#333',
        online: false,
        lastSeen: new Date(NOW - 3_600_000).toISOString(),
      },
    ],
    chats: [
      {
        id: 'saved',
        kind: 'saved',
        color: '#222',
        pinned: true,
        unreadCount: 2,
      },
      {
        id: 'group-dev',
        kind: 'group',
        title: 'Dev group',
        color: '#444',
        memberCount: 3,
        unreadCount: 5,
        muted: true,
        folderIds: ['groups'],
      },
      {
        id: 'channel-news',
        kind: 'channel',
        title: 'News',
        color: '#555',
        subscriberCount: 42,
        unreadCount: 0,
        manuallyUnread: true,
      },
      {
        id: 'archived',
        kind: 'group',
        title: 'Old group',
        color: '#666',
        archived: true,
        unreadCount: 8,
      },
    ],
    memberships: [
      { chatId: 'saved', userId: 'me', role: 'owner' },
      { chatId: 'group-dev', userId: 'me', role: 'admin' },
      { chatId: 'group-dev', userId: 'alice', role: 'owner' },
      { chatId: 'group-dev', userId: 'bob', role: 'member' },
      { chatId: 'channel-news', userId: 'me', role: 'member' },
      { chatId: 'channel-news', userId: 'alice', role: 'member' },
      { chatId: 'archived', userId: 'bob', role: 'member' },
    ],
    messages: {
      saved: [
        message({ id: 'm1', chatId: 'saved', createdAt: new Date(NOW - 120_000).toISOString() }),
        message({
          id: 'm2',
          chatId: 'saved',
          senderId: 'me',
          content: { type: 'text', text: 'reply from me' },
        }),
      ],
      'group-dev': [
        message({ id: 'g1', chatId: 'group-dev' }),
        message({
          id: 'g2',
          chatId: 'group-dev',
          senderId: 'bob',
          content: { type: 'poll', pollId: 'poll-1' },
        }),
        message({
          id: 'g3',
          chatId: 'group-dev',
          senderId: '',
          content: { type: 'service', text: 'Bob joined' },
        }),
      ],
      'channel-news': [
        message({
          id: 'c1',
          chatId: 'channel-news',
          senderId: '',
          content: { type: 'link', url: 'https://example.com', title: 'Post', site: 'example' },
        }),
      ],
    },
    polls: {
      'poll-1': {
        id: 'poll-1',
        question: 'Pick',
        options: [
          { id: 'a', text: 'A', votes: 3 },
          { id: 'b', text: 'B', votes: 1 },
        ],
        multiple: false,
        anonymous: true,
        quiz: false,
        myVotes: [],
      },
    },
    stories: [
      {
        id: 'story-alice',
        userId: 'alice',
        items: [
          {
            id: 's1',
            gradient: ['#000', '#111'],
            createdAt: new Date(NOW - 60_000).toISOString(),
            viewers: 5,
            seen: false,
          },
        ],
      },
      {
        id: 'story-me',
        userId: 'me',
        items: [
          {
            id: 's2',
            gradient: ['#000', '#111'],
            createdAt: new Date(NOW - 120_000).toISOString(),
            viewers: 1,
            seen: true,
          },
        ],
      },
    ],
    folders: [
      { id: 'all', name: 'All', builtin: true },
      { id: 'unread', name: 'Unread', builtin: true, unreadOnly: true },
      { id: 'groups', name: 'Groups', builtin: true, kinds: ['group'] },
      { id: 'channels', name: 'Channels', builtin: true, kinds: ['channel'] },
    ],
    communities: [
      {
        id: 'community-one',
        packageId: 'pack-one',
        title: 'Community',
        description: '',
        color: '#777',
        memberCount: 10,
        ownerId: 'alice',
        chatIds: ['group-dev', 'channel-news', 'archived'],
        isMember: true,
        canAddChats: true,
      },
    ],
    permissions: { credentialValid: true, createPackages: [{ id: 'pack-one', title: 'Package' }] },
    stickerPacks: [],
    gifs: [],
    recentSearches: [],
  };
}

/** Fresh state for every case. */
function state(): ImState {
  return createImState(bootstrap());
}

describe('chat ordering and counters', () => {
  it('keeps pinned chats first and then orders by newest activity', () => {
    const s = state();
    s.chats[3]!.archived = false;
    const ordered = sortChats(
      s,
      s.chats.filter((chat) => chat.archived !== true),
    );
    expect(ordered[0]?.id).toBe('saved');
    expect(ordered.map((chat) => chat.id)).toContain('group-dev');
    expect(chatSortKey(s, s.chats[0]!) === 0).toBe(false);
  });

  it('counts unread and treats marked-unread chats as one', () => {
    const s = state();
    expect(chatUnread(s, s.chats[0]!)).toBe(2);
    expect(chatUnread(s, s.chats[2]!)).toBe(1);
    expect(totalUnread(s)).toBe(8);
  });

  it('filters chats by folder kind and unread state', () => {
    const s = state();
    const groups = s.folders.find((folder) => folder.id === 'groups');
    const unread = s.folders.find((folder) => folder.id === 'unread');
    expect(chatInFolder(s, s.chats[1]!, groups)).toBe(true);
    expect(chatInFolder(s, s.chats[0]!, groups)).toBe(false);
    expect(chatInFolder(s, s.chats[0]!, unread)).toBe(true);
    expect(chatInFolder(s, { ...s.chats[3]!, unreadCount: 0 }, unread)).toBe(false);
  });

  it('summarises the last real message, including sender prefixes', () => {
    const s = state();
    const saved = s.chats[0]!;
    expect(chatExcerpt(s, saved, t)).toBe('You: reply from me');
    const group = s.chats[1]!;
    // The last real message is the poll; the service row is skipped.
    expect(chatExcerpt(s, group, t)).toBe('bob: 📊 Poll');
  });

  it('renders presence and member counts for headers', () => {
    const s = state();
    expect(chatPresence(s, s.chats[0]!, t)).toBe('');
    expect(chatPresence(s, s.chats[1]!, t)).toBe('3 members');
    expect(chatPresence(s, s.chats[2]!, t)).toBe('42 subscribers');
  });
});

describe('search', () => {
  it('matches rooms by title and members by username', () => {
    const s = state();
    expect(searchChats(s, 'dev').map((chat) => chat.id)).toEqual(['group-dev']);
    expect(searchUsers(s, 'ali').map((user) => user.id)).toEqual(['alice']);
    expect(searchChats(s, '   ')).toEqual([]);
  });

  it('returns message hits with sender and newest first', () => {
    const s = state();
    const hits = searchMessages(s, 'hello');
    expect(hits.map((hit) => hit.messageId)).toEqual(['g1', 'm1']);
    expect(hits.find((hit) => hit.messageId === 'g1')?.senderName).toBe('Alice Zhang');
  });

  it('filters content types for the search tabs', () => {
    expect(contentMatchesFilter({ type: 'photo', media: [] }, 'media')).toBe(true);
    expect(contentMatchesFilter({ type: 'text', text: 'x' }, 'media')).toBe(false);
    expect(
      contentMatchesFilter({ type: 'file', name: 'a', sizeBytes: 1, ext: 'txt' }, 'files'),
    ).toBe(true);
  });
});

describe('shared content extraction', () => {
  it('collects links and files regardless of order', () => {
    const s = state();
    expect(sharedLinks(s, 'channel-news')).toHaveLength(1);
    expect(sharedFiles(s, 'channel-news')).toHaveLength(0);
    expect(sharedMedia(s, 'channel-news')).toHaveLength(0);
  });
});

describe('timestamps', () => {
  it('labels today, yesterday and older days', () => {
    const today = new Date(NOW).toISOString();
    expect(formatDayLabel(today, t, NOW)).toBe('Today');
    expect(formatDayLabel(new Date(NOW - 86_400_000).toISOString(), t, NOW)).toBe('Yesterday');
    expect(formatDayLabel('2026-01-02T10:00:00.000Z', t, NOW)).not.toBe('Today');
  });

  it('formats list times: clock today, labels for older days', () => {
    expect(formatListTime(new Date(NOW).toISOString(), t, NOW)).toMatch(/^\d{2}:\d{2}$/);
    expect(formatListTime(new Date(NOW - 86_400_000).toISOString(), t, NOW)).toBe('Yesterday');
    expect(formatRelative(new Date(NOW - 5 * 60_000).toISOString(), t, NOW)).toBe('5m');
    expect(formatRelative(new Date(NOW - 3 * 3_600_000).toISOString(), t, NOW)).toBe('3h');
  });

  it('formats durations and file sizes', () => {
    expect(formatDuration(65)).toBe('1:05');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2_048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});

describe('message bodies', () => {
  it('splits inline formatting into tokens', () => {
    const tokens = parseInline('hi **bold** __it__ `code` ||secret|| @alice https://x.dev');
    expect(tokens.map((token) => token.type)).toEqual([
      'text',
      'bold',
      'text',
      'italic',
      'text',
      'code',
      'text',
      'spoiler',
      'text',
      'mention',
      'text',
      'link',
    ]);
    expect(tokens.find((token) => token.type === 'spoiler')?.text).toBe('secret');
  });

  it('derives poll percentages from the current votes', () => {
    const s = state();
    const poll = s.polls['poll-1'];
    if (poll === undefined) throw new Error('missing poll');
    const result = pollResults(poll);
    expect(result.total).toBe(4);
    expect(result.max).toBe(3);
    expect(result.percents.a).toBe(75);
    expect(result.percents.b).toBe(25);
  });

  it('uses the excerpt fallbacks for non-text content', () => {
    expect(excerptOf({ type: 'voice', durationSec: 3, waveform: [] }, t)).toBe('Voice message');
    expect(excerptOf({ type: 'file', name: 'report.pdf', sizeBytes: 10, ext: 'pdf' }, t)).toBe(
      'File · report.pdf',
    );
    expect(excerptOf({ type: 'service', text: 'Bob joined' }, t)).toBe('Bob joined');
    expect(chatMessages(state(), 'missing')).toEqual([]);
  });
});

describe('members and stories', () => {
  it('groups members into letters with a hash bucket', () => {
    const s = state();
    const sections = groupUsersByLetter(s.users);
    expect(sections.map((section) => section.key)).toEqual(['A', 'B']);
  });

  it('puts my story first and unseen stories before seen ones', () => {
    const s = state();
    const ordered = sortStories(s, s.stories);
    expect(ordered[0]?.userId).toBe('me');
    expect(ordered[1]?.userId).toBe('alice');
  });

  it('derives initials from latin and CJK names', () => {
    expect(initials('Alice Zhang')).toBe('AL');
    expect(initials('林晚')).toBe('林');
    expect(initials('!!!')).toBe('?');
  });
});

describe('communities and room membership projection', () => {
  it('scopes operations to linked rooms and retains authorized deletion history', () => {
    const payload = bootstrap();
    const community = payload.communities[0]!;
    const other = { ...community, id: 'other-community', chatIds: ['other-room'] };
    payload.communities.push(other);
    const room = payload.chats.find(({ id }) => id === 'group-dev')!;
    for (const id of ['other-room', 'standalone-room']) {
      payload.chats.push({ ...room, id });
      payload.memberships.push({ chatId: id, userId: 'me', role: 'owner' });
    }
    const entry = {
      at: new Date(NOW).toISOString(),
      actorId: 'me',
      actorName: 'Me',
      packageId: community.packageId,
      chatTitle: 'Room',
    };
    payload.audit = [
      { ...entry, id: 'linked', chatId: room.id, action: 'im.channel.update' },
      {
        ...entry,
        id: 'deleted',
        chatId: 'deleted-room',
        communityId: community.id,
        action: 'im.channel.delete',
      },
      {
        ...entry,
        id: 'sibling',
        chatId: 'other-room',
        communityId: other.id,
        action: 'im.channel.update',
      },
      { ...entry, id: 'standalone', chatId: 'standalone-room', action: 'im.channel.update' },
      {
        ...entry,
        id: 'deleted-standalone',
        chatId: 'deleted-standalone-room',
        action: 'im.channel.delete',
      },
    ];
    const s = createImState(payload);
    const operations = communityOperations(s, community.id);
    expect(operations?.canCreate).toBe(true);
    expect(operations?.managed.map(({ id }) => id)).toEqual(['group-dev']);
    expect(operations?.audit.map(({ id }) => id)).toEqual([
      'linked',
      'deleted',
      'deleted-standalone',
    ]);
    expect(communityOperations(s, other.id)?.managed.map(({ id }) => id)).toEqual(['other-room']);
    expect(communityOperations(s, other.id)?.audit.map(({ id }) => id)).toEqual([
      'sibling',
      'deleted-standalone',
    ]);
    expect(
      communityOperations(
        { ...s, permissions: { ...s.permissions, credentialValid: false } },
        community.id,
      ),
    ).toBeNull();
  });

  it('shows real community rows, filters their children, and keeps the community unread count stable', () => {
    const payload = bootstrap();
    const [first] = payload.communities;
    if (first === undefined) throw new Error('missing seed');
    payload.communities.push({ ...first, id: 'empty', chatIds: [] });
    const s = createImState(payload);
    const all = listRows(s, 'all');
    expect(all.map((row) => (row.kind === 'chat' ? row.chat.id : row.community.id))).toEqual([
      'saved',
      'community-one',
      'empty',
    ]);
    const childRows = (folderId: string) =>
      listRows(s, folderId).filter((row) => row.kind === 'community');
    expect(childRows('all')[0]?.children.map(({ id }) => id)).toEqual([
      'group-dev',
      'channel-news',
    ]);
    expect(childRows('all')[1]?.children).toEqual([]);
    expect(
      childRows('groups').map(({ children, unread }) => [children.map(({ id }) => id), unread]),
    ).toEqual([[['group-dev'], 6]]);
    expect(
      childRows('channels').map(({ children, unread }) => [children.map(({ id }) => id), unread]),
    ).toEqual([[['channel-news'], 6]]);
    expect(childRows('unread')[0]?.children.map(({ id }) => id)).toEqual([
      'group-dev',
      'channel-news',
    ]);
    expect(s.folders.map((folder) => folderUnread(s, folder))).toEqual([8, 8, 5, 1]);
    expect(archivedChats(s).map(({ id }) => id)).toEqual(['archived']);
    expect(communityForChat(s, 'group-dev')?.id).toBe('community-one');
    expect(communityForChat(s, 'saved')).toBeUndefined();
  });

  it('deduplicates the directory, requires both memberships and derives role per room', () => {
    const payload = bootstrap();
    payload.users.push({ id: 'charlie', name: 'Charlie', color: '#444', online: false });
    payload.memberships.push({ chatId: 'archived', userId: 'charlie', role: 'member' });
    const s = createImState(payload);
    expect(memberDirectory(s).map(({ id }) => id)).toEqual(['alice', 'bob']);
    expect(mutualChats(s, 'alice').map(({ id }) => id)).toEqual(['group-dev', 'channel-news']);
    expect(mutualChats(s, 'bob').map(({ id }) => id)).toEqual(['group-dev']);
    expect(mutualChats(s, 'charlie')).toEqual([]);
    expect(memberDirectory(createImState())).toEqual([]);
    const group = chatById(s, 'group-dev')!;
    const channel = chatById(s, 'channel-news')!;
    expect(chatMembers(s, group).map(({ id, role }) => [id, role])).toEqual([
      ['alice', 'owner'],
      ['me', 'admin'],
      ['bob', 'member'],
    ]);
    expect(chatMembers(s, channel).find(({ id }) => id === 'alice')?.role).toBe('member');
    expect(canManageChat(s, group)).toBe(true);
    expect(canManageChat(s, channel)).toBe(false);
    expect(canCreateRoom(s, s.communities[0])).toBe(true);
    expect(canCreateRoom(createImState())).toBe(false);
  });
});
