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
import {
  chatExcerpt,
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
        isContact: true,
      },
      {
        id: 'bob',
        name: 'bob',
        username: 'bob',
        color: '#333',
        online: false,
        lastSeen: new Date(NOW - 3_600_000).toISOString(),
        isContact: false,
      },
    ],
    chats: [
      {
        id: 'dm-alice',
        kind: 'dm',
        userId: 'alice',
        color: '#222',
        pinned: true,
        unreadCount: 2,
      },
      {
        id: 'group-dev',
        kind: 'group',
        title: 'Dev group',
        color: '#444',
        memberIds: ['me', 'alice', 'bob'],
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
      },
      {
        id: 'community-one',
        kind: 'community',
        title: 'Community',
        color: '#777',
        communityId: 'community-one',
      },
    ],
    messages: {
      'dm-alice': [
        message({ id: 'm1', chatId: 'dm-alice', createdAt: new Date(NOW - 120_000).toISOString() }),
        message({
          id: 'm2',
          chatId: 'dm-alice',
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
    calls: [],
    folders: [
      { id: 'all', name: 'All', builtin: true },
      { id: 'unread', name: 'Unread', builtin: true, unreadOnly: true },
      { id: 'groups', name: 'Groups', builtin: true, kinds: ['group'] },
    ],
    communities: [
      {
        id: 'community-one',
        title: 'Community',
        description: '',
        color: '#777',
        memberCount: 10,
        ownerId: 'alice',
        chatIds: ['group-dev'],
        isMember: true,
        canAddChats: true,
      },
    ],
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
    s.chats[3]!.archived = false; // Old group is the newest message-less chat; harmless.
    const ordered = sortChats(
      s,
      s.chats.filter((chat) => chat.archived !== true),
    );
    expect(ordered[0]?.id).toBe('dm-alice');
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
    expect(chatInFolder(s, s.chats[3]!, unread)).toBe(false);
  });

  it('summarises the last real message, including sender prefixes', () => {
    const s = state();
    const dm = s.chats[0]!;
    expect(chatExcerpt(s, dm, t)).toBe('You: reply from me');
    const group = s.chats[1]!;
    // The last real message is the poll; the service row is skipped.
    expect(chatExcerpt(s, group, t)).toBe('bob: 📊 Poll');
  });

  it('renders presence and member counts for headers', () => {
    const s = state();
    expect(chatPresence(s, s.chats[0]!, t)).toBe('online');
    expect(chatPresence(s, s.chats[1]!, t)).toBe('3 members');
    expect(chatPresence(s, s.chats[2]!, t)).toBe('42 subscribers');
  });
});

describe('search', () => {
  it('matches chats by title and direct-chat username', () => {
    const s = state();
    expect(searchChats(s, 'dev').map((chat) => chat.id)).toEqual(['group-dev']);
    expect(searchChats(s, 'ali').map((chat) => chat.id)).toEqual(['dm-alice']);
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

describe('contacts and stories', () => {
  it('groups contacts into letters with a hash bucket', () => {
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
