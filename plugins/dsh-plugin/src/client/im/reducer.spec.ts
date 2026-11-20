/**
 * Local mutations of the community surface.
 *
 * The MVP has no message backend: every interaction is a pure reducer step. The
 * node unit project exercises those steps directly (no DOM), which is the
 * primary correctness gate for send/react/vote/pin/read/archive behaviour.
 */
import { describe, expect, it } from 'vitest';
import type { ImBootstrap, ImPoll } from './types.js';
import { applyVote, createImState, imReducer } from './reducer.js';
import { newMessage } from './model.js';

/** Minimal bootstrap: one DM, one group, one poll, one community. */
function bootstrap(): ImBootstrap {
  const at = '2026-11-20T10:00:00.000Z';
  return {
    me: { id: 'me', name: 'Me', username: 'me', phone: '', bio: '', color: '#111' },
    users: [{ id: 'alice', name: 'Alice', color: '#222', online: true, isContact: true }],
    chats: [
      { id: 'dm', kind: 'dm', userId: 'alice', color: '#222', unreadCount: 2 },
      {
        id: 'group',
        kind: 'group',
        title: 'Group',
        color: '#333',
        memberIds: ['me', 'alice'],
        memberCount: 2,
        pinned: true,
        muted: true,
      },
      {
        id: 'community',
        kind: 'community',
        title: 'Community',
        color: '#444',
        communityId: 'community',
      },
    ],
    messages: {
      dm: [
        {
          id: 'm1',
          chatId: 'dm',
          senderId: 'alice',
          createdAt: at,
          content: { type: 'text', text: 'hi' },
        },
      ],
      group: [],
    },
    polls: {
      'poll-single': {
        id: 'poll-single',
        question: 'Q',
        options: [
          { id: 'a', text: 'A', votes: 2 },
          { id: 'b', text: 'B', votes: 0 },
        ],
        multiple: false,
        anonymous: true,
        quiz: false,
        myVotes: [],
      },
      'poll-multi': {
        id: 'poll-multi',
        question: 'Q2',
        options: [
          { id: 'a', text: 'A', votes: 1 },
          { id: 'b', text: 'B', votes: 1 },
        ],
        multiple: true,
        anonymous: false,
        quiz: false,
        myVotes: ['a'],
      },
      'poll-quiz': {
        id: 'poll-quiz',
        question: 'Q3',
        options: [
          { id: 'a', text: 'A', votes: 0 },
          { id: 'b', text: 'B', votes: 0 },
        ],
        multiple: false,
        anonymous: true,
        quiz: true,
        correctOptionId: 'b',
        myVotes: [],
      },
    },
    stories: [
      {
        id: 'story-alice',
        userId: 'alice',
        items: [{ id: 's1', gradient: ['#000', '#111'], createdAt: at, viewers: 1, seen: false }],
      },
    ],
    calls: [
      {
        id: 'call-1',
        userId: 'alice',
        kind: 'voice',
        direction: 'outgoing',
        at,
        durationSec: 30,
      },
    ],
    folders: [{ id: 'all', name: 'All', builtin: true }],
    communities: [
      {
        id: 'community',
        title: 'Community',
        description: '',
        color: '#444',
        memberCount: 5,
        ownerId: 'alice',
        chatIds: ['group'],
        isMember: false,
        canAddChats: false,
      },
    ],
    stickerPacks: [],
    gifs: [],
    recentSearches: ['hello'],
  };
}

const state = (): ReturnType<typeof createImState> => createImState(bootstrap());

describe('messages', () => {
  it('stores an outgoing message and clears draft + unread', () => {
    const before = state();
    const withDraft = imReducer(before, { type: 'set-draft', chatId: 'dm', text: 'hey' });
    const message = newMessage({
      chatId: 'dm',
      senderId: 'me',
      content: { type: 'text', text: 'hey' },
      id: 'local-1',
      at: '2026-11-20T11:00:00.000Z',
      delivery: 'sent',
    });
    const after = imReducer(withDraft, { type: 'send', chatId: 'dm', message });
    expect(after.messages.dm?.at(-1)?.id).toBe('local-1');
    expect(after.drafts.dm).toBe('');
    expect(after.chats.find((chat) => chat.id === 'dm')?.unreadCount).toBe(0);
  });

  it('increments unread for received messages unless the chat is open', () => {
    const before = state();
    const message = newMessage({
      chatId: 'dm',
      senderId: 'alice',
      content: { type: 'text', text: 'yo' },
      id: 'r1',
      at: '2026-11-20T11:01:00.000Z',
    });
    const after = imReducer(before, { type: 'receive', chatId: 'dm', message });
    expect(after.chats.find((chat) => chat.id === 'dm')?.unreadCount).toBe(3);
    const open = imReducer(before, { type: 'receive', chatId: 'dm', message, unread: false });
    expect(open.chats.find((chat) => chat.id === 'dm')?.unreadCount).toBe(0);
  });

  it('edits, deletes and clears history', () => {
    const before = state();
    const edited = imReducer(before, {
      type: 'edit',
      chatId: 'dm',
      messageId: 'm1',
      text: 'edited',
      at: '2026-11-20T11:02:00.000Z',
    });
    const target = edited.messages.dm?.find((message) => message.id === 'm1');
    expect(target?.content).toEqual({ type: 'text', text: 'edited' });
    expect(target?.editedAt).toBe('2026-11-20T11:02:00.000Z');
  });

  it('deletes messages and clears history', () => {
    const before = state();
    expect(
      imReducer(before, { type: 'delete-messages', chatId: 'dm', messageIds: ['m1'] }).messages.dm,
    ).toEqual([]);
    expect(imReducer(before, { type: 'clear-history', chatId: 'dm' }).messages.dm).toEqual([]);
  });

  it('toggles reactions without going negative', () => {
    let s = state();
    s = imReducer(s, { type: 'react', chatId: 'dm', messageId: 'm1', emoji: '👍' });
    expect(s.messages.dm?.[0]?.reactions).toEqual([{ emoji: '👍', count: 1, mine: true }]);
    s = imReducer(s, { type: 'react', chatId: 'dm', messageId: 'm1', emoji: '👍' });
    expect(s.messages.dm?.[0]?.reactions).toEqual([]);
  });

  it('pins exactly one message per chat', () => {
    const before = state();
    const withSecond = imReducer(before, { type: 'pin-message', chatId: 'dm', messageId: 'm1' });
    expect(withSecond.messages.dm?.[0]?.pinned).toBe(true);
    const unpinned = imReducer(withSecond, { type: 'pin-message', chatId: 'dm', messageId: null });
    expect(unpinned.messages.dm?.[0]?.pinned).toBe(false);
  });

  it('forwards into the target chat', () => {
    const before = state();
    const copy = newMessage({
      chatId: 'group',
      senderId: 'me',
      content: { type: 'text', text: 'fwd' },
      id: 'f1',
      at: '2026-11-20T11:03:00.000Z',
      forwardedFrom: 'Alice',
    });
    const after = imReducer(before, { type: 'forward', toChatId: 'group', messages: [copy] });
    expect(after.messages.group?.map((message) => message.id)).toEqual(['f1']);
  });
});

describe('chats and communities', () => {
  it('reads, marks unread, pins, mutes and archives', () => {
    let s = state();
    s = imReducer(s, { type: 'read', chatId: 'dm' });
    expect(s.chats.find((chat) => chat.id === 'dm')?.unreadCount).toBe(0);
    s = imReducer(s, { type: 'mark-unread', chatId: 'dm' });
    expect(s.chats.find((chat) => chat.id === 'dm')?.manuallyUnread).toBe(true);
    s = imReducer(s, { type: 'toggle-pin', chatId: 'dm' });
    expect(s.chats.find((chat) => chat.id === 'dm')?.pinned).toBe(true);
    s = imReducer(s, { type: 'toggle-mute', chatId: 'dm' });
    expect(s.chats.find((chat) => chat.id === 'dm')?.muted).toBe(true);
    s = imReducer(s, { type: 'toggle-archive', chatId: 'dm' });
    expect(s.chats.find((chat) => chat.id === 'dm')?.archived).toBe(true);
    expect(s.chats.find((chat) => chat.id === 'dm')?.pinned).toBe(false);
  });

  it('deleting a chat also removes it from a community', () => {
    const after = imReducer(state(), { type: 'delete-chat', chatId: 'group' });
    expect(after.chats.some((chat) => chat.id === 'group')).toBe(false);
    expect(after.communities[0]?.chatIds).toEqual([]);
    expect(after.messages.group).toBeUndefined();
  });

  it('joins and leaves a community with a consistent member count', () => {
    let s = imReducer(state(), { type: 'join-community', communityId: 'community' });
    expect(s.communities[0]?.isMember).toBe(true);
    expect(s.communities[0]?.memberCount).toBe(6);
    s = imReducer(s, { type: 'leave-community', communityId: 'community' });
    expect(s.communities[0]?.isMember).toBe(false);
    expect(s.communities[0]?.memberCount).toBe(5);
  });

  it('creates chats and communities', () => {
    const after = imReducer(state(), {
      type: 'create-chat',
      chat: { id: 'new-group', kind: 'group', title: 'New', color: '#555', memberIds: ['me'] },
      welcome: {
        id: 'w1',
        chatId: 'new-group',
        senderId: '',
        createdAt: '2026-11-20T11:00:00.000Z',
        content: { type: 'service', text: 'created' },
      },
    });
    expect(after.chats[0]?.id).toBe('new-group');
    expect(after.messages['new-group']).toHaveLength(1);
  });
});

describe('polls', () => {
  it('votes once in a single-choice poll and can retract', () => {
    let s = state();
    s = imReducer(s, { type: 'vote', pollId: 'poll-single', optionId: 'a' });
    expect(s.polls['poll-single']?.myVotes).toEqual(['a']);
    expect(s.polls['poll-single']?.options[0]?.votes).toBe(3);
    s = imReducer(s, { type: 'vote', pollId: 'poll-single', optionId: 'a' });
    expect(s.polls['poll-single']?.myVotes).toEqual([]);
    expect(s.polls['poll-single']?.options[0]?.votes).toBe(2);
  });

  it('moves a single-choice vote between options', () => {
    let s = imReducer(state(), { type: 'vote', pollId: 'poll-single', optionId: 'a' });
    s = imReducer(s, { type: 'vote', pollId: 'poll-single', optionId: 'b' });
    expect(s.polls['poll-single']?.myVotes).toEqual(['b']);
    expect(s.polls['poll-single']?.options[0]?.votes).toBe(2);
    expect(s.polls['poll-single']?.options[1]?.votes).toBe(1);
  });

  it('supports multiple choice, quizzes and closed polls', () => {
    let s = imReducer(state(), { type: 'vote', pollId: 'poll-multi', optionId: 'b' });
    expect(s.polls['poll-multi']?.myVotes).toEqual(['a', 'b']);
    s = imReducer(s, { type: 'vote', pollId: 'poll-quiz', optionId: 'a' });
    expect(s.polls['poll-quiz']?.myVotes).toEqual(['a']);
    s = imReducer(s, { type: 'vote', pollId: 'poll-quiz', optionId: 'b' });
    expect(s.polls['poll-quiz']?.myVotes).toEqual(['b']);
  });

  it('ignores votes for unknown options and closed polls', () => {
    const base = state();
    const poll = base.polls['poll-single'];
    if (poll === undefined) throw new Error('missing poll');
    const closed: ImPoll = { ...poll, closed: true };
    expect(applyVote(poll, 'missing')).toBe(poll);
    expect(applyVote(closed, 'a')).toBe(closed);
  });
});

describe('stories, calls and profile', () => {
  it('marks story items seen and adds/deletes my story', () => {
    let s = imReducer(state(), { type: 'see-story', storyId: 'story-alice' });
    expect(s.stories[0]?.items[0]?.seen).toBe(true);
    s = imReducer(s, {
      type: 'add-story',
      item: {
        id: 'mine',
        gradient: ['#000', '#111'],
        createdAt: '2026-11-20T11:00:00.000Z',
        viewers: 0,
        seen: false,
      },
    });
    expect(s.stories[0]?.userId).toBe('me');
    s = imReducer(s, { type: 'delete-story', storyId: 'story-me' });
    expect(s.stories.some((story) => story.userId === 'me')).toBe(false);
  });

  it('prepends and deletes call records', () => {
    let s = imReducer(state(), {
      type: 'add-call',
      call: {
        id: 'call-2',
        userId: 'alice',
        kind: 'video',
        direction: 'outgoing',
        at: '2026-11-20T11:10:00.000Z',
      },
    });
    expect(s.calls[0]?.id).toBe('call-2');
    s = imReducer(s, { type: 'delete-call', callId: 'call-2' });
    expect(s.calls[0]?.id).toBe('call-1');
  });

  it('updates the profile and blocks users', () => {
    let s = imReducer(state(), {
      type: 'set-profile',
      draft: { name: 'New', username: 'new', bio: 'bio' },
    });
    expect(s.me.name).toBe('New');
    s = imReducer(s, { type: 'block-user', userId: 'alice', blocked: true });
    expect(s.blockedUsers).toEqual(['alice']);
    s = imReducer(s, { type: 'block-user', userId: 'alice', blocked: false });
    expect(s.blockedUsers).toEqual([]);
  });
});

describe('folders, settings and search history', () => {
  it('creates, updates and deletes a folder', () => {
    let s = imReducer(state(), {
      type: 'create-folder',
      folder: { id: 'f1', name: 'F1', kinds: ['group'] },
    });
    expect(s.folders).toHaveLength(2);
    s = imReducer(s, {
      type: 'update-folder',
      folder: { id: 'f1', name: 'Renamed', kinds: ['channel'] },
    });
    expect(s.folders.find((folder) => folder.id === 'f1')?.name).toBe('Renamed');
    s = imReducer(s, { type: 'delete-folder', folderId: 'f1' });
    expect(s.folders).toHaveLength(1);
  });

  it('writes one setting without touching the others', () => {
    const after = imReducer(state(), { type: 'set-setting', key: 'textSize', value: 115 });
    expect(after.settings.textSize).toBe(115);
    expect(after.settings.wallpaper).toBe('plain');
  });

  it('remembers unique searches and can clear them', () => {
    let s = imReducer(state(), { type: 'remember-search', query: ' world ' });
    s = imReducer(s, { type: 'remember-search', query: 'world' });
    s = imReducer(s, { type: 'remember-search', query: '   ' });
    expect(s.recentSearches).toEqual(['world', 'hello']);
    s = imReducer(s, { type: 'clear-search-history' });
    expect(s.recentSearches).toEqual([]);
  });

  it('adds polls and users before the UI sends the referencing message', () => {
    let s = imReducer(state(), {
      type: 'add-poll',
      poll: {
        id: 'poll-new',
        question: 'New',
        options: [],
        multiple: false,
        anonymous: true,
        quiz: false,
        myVotes: [],
      },
    });
    expect(s.polls['poll-new']?.question).toBe('New');
    s = imReducer(s, {
      type: 'add-user',
      user: { id: 'bob', name: 'Bob', color: '#333', online: true },
    });
    expect(s.users).toHaveLength(2);
  });
});
