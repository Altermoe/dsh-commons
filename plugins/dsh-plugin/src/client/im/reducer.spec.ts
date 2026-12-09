/** Projection and local view transitions of the community surface. */
import { describe, expect, it } from 'vitest';
import { textDraft } from './composer/draft.js';
import type { ImBootstrap, ImPoll, ImMessage } from './types.js';
import { applyVote, createImState, imReducer } from './reducer.js';
import {
  chatById,
  communityOperations,
  newMessage,
  pinnedMessage,
  searchMessages,
} from './model.js';

/** Minimal bootstrap: two groups, one poll, one community. */
function bootstrap(): ImBootstrap {
  const at = '2026-11-20T10:00:00.000Z';
  return {
    me: { id: 'me', name: 'Me', username: 'me', bio: '', color: '#111' },
    users: [{ id: 'alice', name: 'Alice', color: '#222', online: true }],
    chats: [
      { id: 'room', kind: 'group', title: 'Room', color: '#222', unreadCount: 2 },
      {
        id: 'group',
        kind: 'group',
        title: 'Group',
        color: '#333',
        memberCount: 2,
        pinned: true,
        muted: true,
      },
    ],
    memberships: [
      { chatId: 'room', userId: 'me', role: 'member' },
      { chatId: 'room', userId: 'alice', role: 'member' },
      { chatId: 'group', userId: 'me', role: 'owner' },
    ],
    messages: {
      room: [
        {
          id: 'm1',
          chatId: 'room',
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
    folders: [{ id: 'all', name: 'All', builtin: true }],
    communities: [
      {
        id: 'community',
        packageId: 'pkg-one',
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

function withMessage(payload: ImBootstrap, message: ImMessage) {
  const history = payload.messages[message.chatId] ?? [];
  payload.messages[message.chatId] = [...history, message];
  return payload;
}

describe('messages', () => {
  it('applies a sent snapshot and clears only the draft that was sent', () => {
    const draft = textDraft('hey');
    const withDraft = imReducer(state(), { type: 'set-draft', chatId: 'room', draft });
    const message = newMessage({
      chatId: 'room',
      senderId: 'me',
      content: { type: 'text', text: 'hey' },
      id: 'local-1',
      at: '2026-11-20T11:00:00.000Z',
      delivery: 'sent',
    });
    const payload = withMessage(bootstrap(), message);
    payload.chats[0]!.unreadCount = 0;
    const refreshed = imReducer(withDraft, { type: 'snapshot', bootstrap: payload });
    expect(refreshed.messages.room?.at(-1)?.id).toBe('local-1');
    expect(refreshed.drafts.room).toBe(draft);
    const after = imReducer(refreshed, { type: 'message-sent', chatId: 'room', draft });
    expect(after.drafts.room).toEqual([]);
    expect(chatById(after, 'room')?.unreadCount).toBe(0);
    const newer = imReducer(after, {
      type: 'set-draft',
      chatId: 'room',
      draft: textDraft('next draft'),
    });
    expect(imReducer(newer, { type: 'message-sent', chatId: 'room', draft })).toBe(newer);
  });

  it('restores persisted text and keeps unsent files scoped to their room and account', () => {
    const snapshot = bootstrap();
    const initial = createImState({
      ...snapshot,
      local: {
        drafts: { room: 'saved text' },
        recentSearches: [],
        folders: [],
        settings: state().settings,
        blockedUsers: [],
      },
    });
    expect(initial.drafts.room).toEqual(textDraft('saved text'));
    const draft = [
      ...textDraft('before'),
      { type: 'media' as const, id: 'local-id', file: new File(['test'], 'notes.txt') },
      ...textDraft('after'),
    ];
    const composed = imReducer(initial, { type: 'set-draft', chatId: 'room', draft });
    const refreshed = imReducer(composed, { type: 'snapshot', bootstrap: snapshot });
    expect(refreshed.drafts.room).toBe(draft);
    const newer = imReducer(refreshed, {
      type: 'set-draft',
      chatId: 'room',
      draft: [...draft, ...textDraft('!')],
    });
    expect(imReducer(newer, { type: 'message-sent', chatId: 'room', draft })).toBe(newer);
    const switched = imReducer(refreshed, {
      type: 'snapshot',
      bootstrap: { ...snapshot, me: { ...snapshot.me, id: 'other-account' } },
    });
    expect(switched.drafts).toEqual({});
  });

  it('keeps new messages unread until the receipt for the current snapshot arrives', () => {
    const before = imReducer(state(), { type: 'read', chatId: 'room' });
    const payload = withMessage(
      bootstrap(),
      newMessage({
        chatId: 'room',
        senderId: 'alice',
        content: { type: 'text', text: 'yo' },
        id: 'r1',
        at: '2026-11-20T11:01:00.000Z',
      }),
    );
    payload.chats[0]!.unreadCount = 3;
    const after = imReducer(before, { type: 'snapshot', bootstrap: payload });
    expect(chatById(after, 'room')?.unreadCount).toBe(3);
    expect(imReducer(after, { type: 'read', chatId: 'room', expectedLastId: 'm1' })).toBe(after);
    expect(imReducer(after, { type: 'read', chatId: 'room', expectedLastId: null })).toBe(after);
    const open = imReducer(after, { type: 'read', chatId: 'room', expectedLastId: 'r1' });
    expect(chatById(open, 'room')?.unreadCount).toBe(0);
  });

  it('replaces edited text and its timestamp on read-back', () => {
    const payload = bootstrap();
    Object.assign(payload.messages.room![0]!, {
      content: { type: 'text', text: 'edited' },
      editedAt: '2026-11-20T11:02:00.000Z',
    });
    const edited = imReducer(state(), { type: 'snapshot', bootstrap: payload });
    const target = edited.messages.room?.find((message) => message.id === 'm1');
    expect(target?.content).toEqual({ type: 'text', text: 'edited' });
    expect(target?.editedAt).toBe('2026-11-20T11:02:00.000Z');
  });

  it('projects a personal delete or a shared clear in the message index', () => {
    const payload = bootstrap();
    payload.personal = { room: { hiddenMessageIds: ['m1'] } };
    expect(imReducer(state(), { type: 'snapshot', bootstrap: payload }).messages.room).toEqual([]);
    expect(
      imReducer(state(), { type: 'snapshot', bootstrap: { ...bootstrap(), messages: {} } }).messages
        .room,
    ).toEqual([]);
  });

  it('toggles reactions without going negative and preserves them on read-back', () => {
    let s = imReducer(state(), { type: 'react', chatId: 'room', messageId: 'm1', emoji: '👍' });
    expect(s.messages.room?.[0]?.reactions).toEqual([{ emoji: '👍', count: 1, mine: true }]);
    s = imReducer(s, { type: 'snapshot', bootstrap: bootstrap() });
    expect(s.messages.room?.[0]?.reactions?.[0]?.mine).toBe(true);
    s = imReducer(s, { type: 'react', chatId: 'room', messageId: 'm1', emoji: '👍' });
    expect(s.messages.room?.[0]?.reactions).toEqual([]);
  });

  it('applies shared pin and unpin updates', () => {
    const payload = bootstrap();
    payload.messages.room![0]!.pinned = true;
    const pinned = imReducer(state(), { type: 'snapshot', bootstrap: payload });
    expect(pinnedMessage(pinned, 'room')?.id).toBe('m1');
    expect(
      pinnedMessage(imReducer(pinned, { type: 'snapshot', bootstrap: bootstrap() }), 'room'),
    ).toBeUndefined();
  });

  it('updates the forwarding destination from a snapshot', () => {
    const copy = newMessage({
      chatId: 'group',
      senderId: 'me',
      content: { type: 'text', text: 'fwd' },
      id: 'f1',
      at: '2026-11-20T11:03:00.000Z',
      forwardedFrom: 'Alice',
    });
    const after = imReducer(state(), {
      type: 'snapshot',
      bootstrap: withMessage(bootstrap(), copy),
    });
    expect(after.messages.group?.map((message) => message.id)).toEqual(['f1']);
  });
});

describe('chats and communities', () => {
  it('preserves unread choices and projects personal pin, mute and archive', () => {
    let s = imReducer(state(), { type: 'read', chatId: 'room' });
    expect(chatById(s, 'room')?.unreadCount).toBe(0);
    s = imReducer(s, { type: 'mark-unread', chatId: 'room' });
    expect(chatById(s, 'room')?.manuallyUnread).toBe(true);
    const payload = bootstrap();
    payload.personal = { room: { pinned: true, muted: true } };
    s = imReducer(s, { type: 'snapshot', bootstrap: payload });
    expect(chatById(s, 'room')?.pinned).toBe(true);
    expect(chatById(s, 'room')?.muted).toBe(true);
    expect(chatById(s, 'room')?.manuallyUnread).toBe(true);
    const archived = imReducer(s, {
      type: 'snapshot',
      bootstrap: { ...payload, personal: { room: { archived: true, pinned: false } } },
    });
    expect(chatById(archived, 'room')?.archived).toBe(true);
    expect(chatById(archived, 'room')?.pinned).toBe(false);
  });

  it('removes unavailable rooms from relationships and history', () => {
    const payload = bootstrap();
    payload.chats = payload.chats.filter(({ id }) => id !== 'group');
    const after = imReducer(state(), { type: 'snapshot', bootstrap: payload });
    expect(after.chats.some((chat) => chat.id === 'group')).toBe(false);
    expect(after.communities[0]?.chatIds).toEqual([]);
    expect(after.messages.group).toBeUndefined();
  });

  it('projects a joined and a left community with its member count', () => {
    const joined = bootstrap();
    Object.assign(joined.communities[0]!, { isMember: true, memberCount: 6 });
    let s = imReducer(state(), { type: 'snapshot', bootstrap: joined });
    expect(s.communities[0]?.isMember).toBe(true);
    expect(s.communities[0]?.memberCount).toBe(6);
    s = imReducer(s, { type: 'snapshot', bootstrap: bootstrap() });
    expect(s.communities[0]?.isMember).toBe(false);
    expect(s.communities[0]?.memberCount).toBe(5);
  });

  it('projects a new owner and keeps an empty community as an independent entity', () => {
    const payload = bootstrap();
    payload.chats.push({ id: 'new-group', kind: 'group', title: 'New', color: '#555' });
    payload.memberships.push({ chatId: 'new-group', userId: 'me', role: 'owner' });
    payload.communities[0]!.chatIds = [];
    const after = imReducer(state(), { type: 'snapshot', bootstrap: payload });
    expect(chatById(after, 'new-group')?.myRole).toBe('owner');
    expect(after.communities[0]?.chatIds).toEqual([]);
    expect(chatById(after, 'community')).toBeUndefined();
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

describe('profile and legacy payloads', () => {
  it('ignores retired records and supports an absent snapshot', () => {
    const payload = bootstrap();
    const oldCall = { id: 'call-1', kind: 'voice', userId: 'alice' };
    const legacy = {
      ...payload,
      calls: [oldCall],
      stories: [{ id: 'old-story', userId: 'alice' }],
      me: { ...payload.me, phone: 'legacy-phone' },
    };
    for (const kind of ['dm', 'bot', 'community']) {
      legacy.chats.push({
        id: kind,
        kind: kind as ImBootstrap['chats'][number]['kind'],
        color: '#555',
      });
      legacy.messages[kind] = [
        newMessage({
          chatId: kind,
          senderId: 'alice',
          content: { type: 'text', text: 'retired preview text' },
        }),
      ];
    }
    legacy.folders.push({
      id: 'bots',
      name: 'Bots',
      kinds: ['bot' as ImBootstrap['chats'][number]['kind']],
    });
    const s = createImState(legacy);
    expect(s).not.toHaveProperty('calls');
    expect(s).not.toHaveProperty('stories');
    expect(s.me).not.toHaveProperty('phone');
    expect(s.chats.map(({ id }) => id)).toEqual(['room', 'group']);
    expect(s.folders.map(({ id }) => id)).toEqual(['all']);
    expect(searchMessages(s, 'retired preview text')).toEqual([]);
    const missing = imReducer(s, { type: 'snapshot', bootstrap: null });
    expect(missing.chats).toEqual([]);
    expect(communityOperations(missing, 'community')).toBeNull();
  });

  it('updates the profile and blocks users', () => {
    let s = imReducer(state(), {
      type: 'set-profile',
      draft: { name: 'New', username: 'new', bio: 'bio' },
    });
    expect(s.me).toMatchObject({ name: 'New', username: 'new', bio: 'bio', color: '#111' });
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

  it('keeps personal state while applying new polls and members from the snapshot', () => {
    let s = imReducer(state(), { type: 'set-draft', chatId: 'room', draft: textDraft('draft') });
    s = imReducer(s, { type: 'create-folder', folder: { id: 'mine', name: 'Mine' } });
    s = imReducer(s, { type: 'set-setting', key: 'textSize', value: 115 });
    const payload = bootstrap();
    payload.polls['poll-new'] = {
      id: 'poll-new',
      question: 'New',
      options: [],
      multiple: false,
      anonymous: true,
      quiz: false,
      myVotes: [],
    };
    payload.users.push({ id: 'bob', name: 'Bob', color: '#333', online: true });
    s = imReducer(s, { type: 'snapshot', bootstrap: payload });
    expect(s.polls['poll-new']?.question).toBe('New');
    expect(s.users).toHaveLength(2);
    expect(s.drafts.room).toEqual(textDraft('draft'));
    expect(s.folders.find(({ id }) => id === 'mine')?.name).toBe('Mine');
    expect(s.settings.textSize).toBe(115);
  });
});
