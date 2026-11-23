import { describe, expect, it } from 'vitest';
import type { ImCommand, ImCommandReceipt, ImErrorCode } from '../im/commands.js';
import { archivedChats, listRows } from '../im/chats/rows.js';
import {
  canCreateRoom,
  canManageChat,
  chatById,
  communityOperations,
  pinnedMessage,
  searchChats,
  searchMessages,
} from '../im/model.js';
import { createImState } from '../im/reducer.js';
import type { ImBootstrap } from '../im/types.js';
import type { StatusPayload, Transport } from '../types.js';
import { createMockTransport, initialState } from './fixtures.js';
import type { MockTransportOptions } from './fixtures.js';

const GENERAL = 'chat-general';
const HELP = 'chat-help';
const ANNOUNCE = 'chat-announce';
const INDIE = 'comm-indie';
const AI = 'comm-ai-lab';
const PACK = 'pkg-indie';
const MEMBER = 'u-tangguo';
const OWNER = 'u-shenyi';
const AS_OF = Date.parse('2026-11-23T06:00:00.000Z');

function setup(scenario: MockTransportOptions['scenario'] = 'operator') {
  let now = AS_OF;
  const shared = initialState(() => now);
  const bind = (identityId?: string) =>
    createMockTransport(shared, { scenario, delayMs: 0, identityId });
  return {
    operator: bind(),
    bind,
    advance: (ms: number) => {
      now += ms;
    },
    shared,
  };
}

async function status(bound: Transport): Promise<StatusPayload> {
  const response = await bound('status', { method: 'GET' });
  expect(response.ok).toBe(true);
  return (await response.json()) as StatusPayload;
}

async function read(bound: Transport): Promise<ImBootstrap> {
  const payload = await status(bound);
  if (payload.community === undefined) throw new Error('Expected community data');
  return payload.community;
}

function post(bound: Transport, command: unknown) {
  return bound('im/command', { method: 'POST', body: JSON.stringify(command) });
}

async function write(bound: Transport, command: ImCommand): Promise<ImCommandReceipt> {
  const response = await post(bound, command);
  const body = await response.json();
  expect(response.ok, JSON.stringify(body)).toBe(true);
  expect(body).toMatchObject({ ok: true });
  expect(Object.keys(body as object).every((key) => key === 'ok' || key === 'id')).toBe(true);
  return body as ImCommandReceipt;
}

async function reject(
  bound: Transport,
  command: ImCommand,
  code: ImErrorCode,
  watchers: Transport[] = [bound],
) {
  const before = await Promise.all(watchers.map(read));
  const response = await post(bound, command);
  expect(response.ok).toBe(false);
  expect(await response.json()).toMatchObject({ error: { code } });
  expect(await Promise.all(watchers.map(read))).toEqual(before);
}

const channel = {
  action: 'im.channel.create',
  title: 'Preview bulletin',
  description: '',
  kind: 'channel',
  packageId: PACK,
  color: '#abcd12',
  isPublic: false,
} as const;

const send = (chatId: string, text: string): ImCommand => ({
  action: 'im.messages.send',
  chatId,
  content: { type: 'text', text },
});

function role(payload: ImBootstrap, chatId: string, userId: string) {
  return payload.memberships.find((entry) => entry.chatId === chatId && entry.userId === userId)
    ?.role;
}

describe('preview community creation and participation', () => {
  it('lets an actor with zero manageable rooms create their first channel and denies an unauthorized link atomically', async () => {
    const { operator, bind } = setup();
    const firstTime = bind('u-moqi');
    const before = createImState(await read(firstTime));
    expect(canCreateRoom(before)).toBe(true);
    expect(before.chats.filter((chat) => canManageChat(before, chat))).toEqual([]);

    await reject(firstTime, { ...channel, communityId: INDIE }, 'IM_FORBIDDEN', [
      firstTime,
      operator,
    ]);
    const { id } = await write(firstTime, channel);
    expect(id).toBeTruthy();
    const reread = await read(bind('u-moqi'));
    expect(reread.chats.find((chat) => chat.id === id)).toMatchObject({
      kind: 'channel',
      packageId: PACK,
    });
    expect(role(reread, id!, 'u-moqi')).toBe('owner');
    expect(reread.communities.every((entry) => !entry.chatIds.includes(id!))).toBe(true);
    await reject(bind(MEMBER), channel, 'IM_FORBIDDEN', [bind(MEMBER), operator]);
    await reject(
      bind(MEMBER),
      {
        action: 'im.community.create',
        title: 'Denied',
        packageId: PACK,
        description: '',
        color: '#123456',
      },
      'IM_FORBIDDEN',
      [bind(MEMBER), operator],
    );
  });

  it('stores empty hubs without proxy conversations and preserves real message history', async () => {
    const { operator } = setup();
    const seed = await read(operator);
    const { id } = await write(operator, {
      action: 'im.community.create',
      title: 'New hub',
      packageId: PACK,
      color: '#123456',
      description: '',
    });
    const created = await read(operator);
    expect(created.chats).toEqual(seed.chats);
    expect(created.messages).toEqual(seed.messages);
    expect(created.communities.find((entry) => entry.id === id)).toMatchObject({
      canAddChats: true,
      chatIds: [],
      ownerId: 'me',
    });
    const group = await write(operator, {
      ...channel,
      kind: 'group',
      title: 'Linked group',
      communityId: id,
    });
    expect((await read(operator)).communities.find((entry) => entry.id === id)?.chatIds).toEqual([
      group.id,
    ]);
    const top = await write(operator, { ...channel, kind: 'group', title: 'Independent group' });
    const rows = listRows(createImState(await read(operator)), 'all');
    expect(rows.filter((row) => row.kind === 'chat' && row.chat.id === top.id)).toHaveLength(1);
    expect(rows.filter((row) => row.kind === 'chat' && row.chat.id === GENERAL)).toHaveLength(0);
    expect(Object.keys(seed.messages)).toEqual(
      expect.arrayContaining([GENERAL, 'chat-ai', 'chat-saved']),
    );
    expect(seed.messages['chat-community']).toBeUndefined();
    expect(seed.messages['chat-ai-hub']).toBeUndefined();
    expect(Object.keys(seed.messages).filter((id) => /chat-dm|chat-bot/.test(id))).toEqual([]);
  });

  it('joins and leaves as a participant, protects private history, and edits or forwards group messages', async () => {
    const { operator, bind, advance } = setup();
    const outsider = bind('u-hanna');
    const before = await read(outsider);
    expect(before.messages[HELP]).toBeUndefined();
    expect(before.chats.find(({ id }) => id === HELP)?.canJoin).toBe(true);
    expect(before.communities.find(({ id }) => id === INDIE)?.isMember).toBe(false);
    await reject(outsider, send(HELP, 'before joining'), 'IM_FORBIDDEN', [operator, outsider]);

    await write(outsider, { action: 'im.community.join', communityId: INDIE });
    expect((await read(outsider)).communities.find(({ id }) => id === INDIE)?.memberCount).toBe(
      (before.communities.find(({ id }) => id === INDIE)?.memberCount ?? 0) + 1,
    );
    await write(outsider, { action: 'im.members.join', chatId: HELP });
    const sent = await write(outsider, send(HELP, 'room participation'));
    expect((await read(operator)).messages[HELP]?.at(-1)).toMatchObject({
      id: sent.id,
      senderId: 'u-hanna',
    });
    advance(1000);
    await write(outsider, {
      action: 'im.messages.edit',
      chatId: HELP,
      messageId: sent.id!,
      text: 'edited participation',
    });
    const edited = (await read(operator)).messages[HELP]?.at(-1);
    expect(edited?.editedAt).toBe(new Date(AS_OF + 1000).toISOString());
    expect(edited?.content).toEqual({ type: 'text', text: 'edited participation' });
    await reject(
      operator,
      { action: 'im.messages.edit', chatId: HELP, messageId: sent.id!, text: 'different author' },
      'IM_FORBIDDEN',
    );
    await write(operator, {
      action: 'im.messages.forward',
      chatId: 'chat-saved',
      fromChatId: HELP,
      messageIds: [sent.id!],
    });
    expect((await read(operator)).messages['chat-saved']?.at(-1)).toMatchObject({
      forwardedFrom: 'Hanna Li',
      content: { type: 'text', text: 'edited participation' },
    });
    expect((await read(outsider)).chats.some(({ kind }) => kind === 'saved')).toBe(false);
    await reject(outsider, send('chat-saved', 'not my folder'), 'IM_FORBIDDEN', [
      operator,
      outsider,
    ]);
    await write(outsider, { action: 'im.members.leave', chatId: HELP });
    await write(outsider, { action: 'im.community.leave', communityId: INDIE });
    const left = await read(outsider);
    expect(role(left, HELP, 'u-hanna')).toBeUndefined();
    expect(left.messages[HELP]).toBeUndefined();
    expect(left.communities.find(({ id }) => id === INDIE)?.memberCount).toBe(
      before.communities.find(({ id }) => id === INDIE)?.memberCount,
    );
  });
});

describe('preview channel operations', () => {
  it('shares an announcement and pin through create, link, add member and archive, with one audit per write', async () => {
    const { operator, bind, advance } = setup();
    const member = bind(MEMBER);
    const created = await write(operator, channel);
    const chatId = created.id!;
    expect((await read(member)).chats.some(({ id }) => id === chatId)).toBe(false);
    await write(operator, { action: 'im.channel.move', chatId, communityId: INDIE });
    expect((await read(operator)).communities.find(({ id }) => id === INDIE)?.chatIds.at(-1)).toBe(
      chatId,
    );
    await write(operator, { action: 'im.members.add', chatId, userId: MEMBER });
    expect(role(await read(member), chatId, MEMBER)).toBe('member');
    await reject(operator, { action: 'im.members.add', chatId, userId: MEMBER }, 'IM_CONFLICT', [
      operator,
      member,
    ]);
    advance(5000);
    const announcement = await write(operator, {
      action: 'im.messages.announce',
      chatId,
      text: 'First bulletin',
    });
    const messageId = announcement.id!;
    expect((await read(member)).messages[chatId]).toEqual([
      expect.objectContaining({
        id: messageId,
        senderId: '',
        content: { type: 'text', text: 'First bulletin' },
      }),
    ]);
    await write(operator, { action: 'im.messages.pin', chatId, messageId });
    const memberWithPin = createImState(await read(member));
    expect(pinnedMessage(memberWithPin, chatId)?.id).toBe(messageId);
    expect(memberWithPin.communities.find(({ id }) => id === INDIE)?.chatIds).toContain(chatId);
    expect(chatById(memberWithPin, chatId)?.memberCandidates).toBeUndefined();
    expect(memberWithPin.audit).toEqual([]);

    await write(operator, { action: 'im.channel.archive', chatId, archived: true });
    const archived = createImState(await read(bind(MEMBER)));
    expect(archivedChats(archived).map(({ id }) => id)).toContain(chatId);
    expect(pinnedMessage(archived, chatId)?.id).toBe(messageId);
    await reject(
      operator,
      { action: 'im.messages.announce', chatId, text: 'Forbidden after archive' },
      'IM_ROOM_ARCHIVED',
      [operator, member],
    );
    await reject(operator, send('chat-archive', 'Forbidden archive message'), 'IM_ROOM_ARCHIVED', [
      operator,
      member,
    ]);
    const ops = (await read(operator)).audit!;
    expect(ops.map(({ action }) => action)).toEqual([
      'im.channel.archive',
      'im.messages.pin',
      'im.messages.announce',
      'im.members.add',
      'im.channel.move',
      'im.channel.create',
    ]);
    expect(
      ops.every(
        (entry) => entry.chatId === chatId && entry.actorId === 'me' && entry.packageId === PACK,
      ),
    ).toBe(true);
    expect(ops.find(({ action }) => action === 'im.messages.announce')?.at).toBe(
      new Date(AS_OF + 5000).toISOString(),
    );
    expect((await read(bind(OWNER))).audit).toEqual(ops);
  });

  it('authorizes each room independently and ignores client-supplied identity or role', async () => {
    const { operator, bind, shared } = setup();
    shared.secretConfigured = true;
    const main = createImState(await read(operator));
    expect(main.chats.filter((chat) => canManageChat(main, chat)).map(({ id }) => id)).toEqual([
      GENERAL,
    ]);
    const noCredential = bind('u-jianghe');
    expect(role(await read(noCredential), GENERAL, 'u-jianghe')).toBe('admin');
    expect(communityOperations(createImState(await read(noCredential)), INDIE)).toBeNull();
    const onlyNodeAdmin = bind(MEMBER);
    expect((await status(onlyNodeAdmin)).admin?.tokenConfigured).toBe(true);
    expect((await read(onlyNodeAdmin)).permissions?.credentialValid).toBe(false);
    for (const command of [
      { action: 'im.messages.pin', messageId: null },
      { action: 'im.messages.delete', messageIds: ['arbitrary'] },
      { action: 'im.messages.clear' },
      { action: 'im.channel.archive', archived: true },
      { action: 'im.channel.delete' },
      { action: 'im.channel.slowmode', seconds: 5 },
      { action: 'im.members.add', userId: 'u-hanna' },
      { action: 'im.members.remove', userId: MEMBER },
      { action: 'im.members.ban', userId: MEMBER },
      { action: 'im.members.role', userId: MEMBER, role: 'admin' },
    ] as const) {
      await reject(operator, { ...command, chatId: HELP } as ImCommand, 'IM_FORBIDDEN');
    }
    for (const bound of [noCredential, onlyNodeAdmin]) {
      const response = await post(bound, {
        action: 'im.messages.clear',
        chatId: GENERAL,
        role: 'owner',
        actorId: OWNER,
      });
      expect(await response.json()).toMatchObject({ error: { code: 'IM_FORBIDDEN' } });
      expect((await read(bound)).audit).toEqual([]);
    }
    expect((await read(operator)).audit).toEqual([]);
    const plain = setup('nonoperator');
    const nonoperator = createImState(await read(plain.operator));
    expect(nonoperator.chats.find(({ id }) => id === GENERAL)?.myRole).toBe('member');
    expect(communityOperations(nonoperator, INDIE)).toBeNull();
    await reject(plain.operator, { action: 'im.channel.delete', chatId: GENERAL }, 'IM_FORBIDDEN');
  });

  it('keeps an ordinary member’s personal preferences and history on the same transport', async () => {
    const { operator, bind } = setup();
    const member = bind(MEMBER);
    const original = await read(operator);
    const memberBefore = await read(member);
    expect(memberBefore.recentSearches).toEqual([]);
    expect(Object.values(memberBefore.polls).flatMap(({ myVotes }) => myVotes)).toEqual([]);
    const pinned = original.messages[GENERAL]?.find((message) => message.pinned === true);
    expect(pinned).toBeDefined();
    for (const operation of ['pin', 'mute', 'archive'] as const) {
      await write(member, {
        action: 'im.personal.update',
        chatId: GENERAL,
        operation,
        value: true,
      });
    }
    const preferences = createImState(await read(bind(MEMBER)));
    expect(chatById(preferences, GENERAL)).toMatchObject({ archived: true, muted: true });
    await write(member, { action: 'im.personal.update', chatId: GENERAL, operation: 'clear' });
    expect((await read(bind(MEMBER))).messages[GENERAL]).toEqual([]);
    expect((await read(operator)).messages[GENERAL]).toEqual(original.messages[GENERAL]);
    expect(pinnedMessage(createImState(await read(operator)), GENERAL)?.id).toBe(pinned?.id);
    await write(operator, send(GENERAL, 'after the personal clear'));
    expect((await read(member)).messages[GENERAL]).toHaveLength(1);
    await write(member, { action: 'im.personal.update', chatId: GENERAL, operation: 'hide' });
    const memberView = createImState(await read(bind(MEMBER)));
    expect(chatById(memberView, GENERAL)).toBeUndefined();
    expect(searchChats(memberView, '综合讨论')).toEqual([]);
    expect(role(await read(member), GENERAL, MEMBER)).toBe('member');
    expect((await read(operator)).audit).toEqual([]);
    expect(chatById(createImState(await read(operator)), GENERAL)).toBeDefined();
  });

  it('deletes or clears shared messages consistently and leaves other rooms intact', async () => {
    const { operator, bind } = setup();
    const member = bind(MEMBER);
    const before = await read(operator);
    const sent = await write(operator, send(GENERAL, 'shared-removal-marker'));
    await write(operator, { action: 'im.messages.pin', chatId: GENERAL, messageId: sent.id! });
    expect(pinnedMessage(createImState(await read(member)), GENERAL)?.id).toBe(sent.id);
    await write(operator, { action: 'im.messages.pin', chatId: GENERAL, messageId: null });
    expect(pinnedMessage(createImState(await read(member)), GENERAL)).toBeUndefined();
    const fromOtherRoom = before.messages[HELP]?.[0]?.id;
    expect(fromOtherRoom).toBeTruthy();
    await reject(
      operator,
      { action: 'im.messages.delete', chatId: GENERAL, messageIds: [sent.id!, fromOtherRoom!] },
      'IM_NOT_FOUND',
      [operator, member],
    );
    const memberMessage = await write(member, send(GENERAL, 'other author marker'));
    await write(operator, {
      action: 'im.messages.delete',
      chatId: GENERAL,
      messageIds: [sent.id!, memberMessage.id!],
    });
    for (const view of [operator, member]) {
      expect(searchMessages(createImState(await read(view)), 'marker')).toEqual([]);
    }
    await write(operator, { action: 'im.messages.clear', chatId: GENERAL });
    for (const view of [operator, member]) {
      const snapshot = await read(view);
      expect(snapshot.messages[GENERAL]).toEqual([]);
      expect(snapshot.messages[HELP]).toEqual(
        before.messages[HELP]?.map((message) =>
          view === operator
            ? message
            : {
                ...message,
                delivery: undefined,
                reactions: message.reactions?.map((reaction) => ({ ...reaction, mine: false })),
              },
        ),
      );
      expect(role(snapshot, GENERAL, MEMBER)).toBe('member');
    }
  });

  it('moves only with both grants and scopes role changes, slow mode, bans and deletion to the target', async () => {
    const { operator, bind, advance } = setup();
    const owner = bind(OWNER);
    const member = bind(MEMBER);
    await reject(
      operator,
      { action: 'im.channel.move', chatId: GENERAL, communityId: AI },
      'IM_FORBIDDEN',
      [operator, owner, member],
    );
    await write(owner, { action: 'im.channel.move', chatId: GENERAL, communityId: AI });
    let snapshot = await read(owner);
    expect(snapshot.communities.find(({ id }) => id === INDIE)?.chatIds).not.toContain(GENERAL);
    expect(snapshot.communities.find(({ id }) => id === AI)?.chatIds.at(-1)).toBe(GENERAL);
    await reject(
      operator,
      { action: 'im.channel.move', chatId: GENERAL, communityId: null },
      'IM_FORBIDDEN',
      [operator, owner, member],
    );
    await write(owner, { action: 'im.channel.move', chatId: GENERAL, communityId: null });
    expect((await read(owner)).communities.every((entry) => !entry.chatIds.includes(GENERAL))).toBe(
      true,
    );
    await write(owner, { action: 'im.channel.move', chatId: GENERAL, communityId: INDIE });
    const edit = {
      action: 'im.channel.update',
      chatId: GENERAL,
      title: 'Renamed room',
      description: 'New description',
      color: '#123456',
    } as const;
    await write(operator, { ...edit, kind: 'channel' });
    expect((await read(member)).chats.find(({ id }) => id === GENERAL)).toMatchObject({
      title: edit.title,
      description: edit.description,
      color: edit.color,
      kind: 'channel',
    });
    await reject(member, send(GENERAL, 'subscriber cannot post'), 'IM_FORBIDDEN', [
      operator,
      member,
    ]);
    await write(operator, { ...edit, kind: 'group' });
    await reject(
      operator,
      { action: 'im.members.role', chatId: GENERAL, userId: MEMBER, role: 'admin' },
      'IM_FORBIDDEN',
      [owner, member],
    );
    await write(owner, {
      action: 'im.members.role',
      chatId: GENERAL,
      userId: MEMBER,
      role: 'admin',
    });
    snapshot = await read(member);
    expect(role(snapshot, GENERAL, MEMBER)).toBe('admin');
    expect(role(snapshot, HELP, MEMBER)).toBe('member');
    await reject(
      owner,
      { action: 'im.members.ban', chatId: GENERAL, userId: MEMBER },
      'IM_FORBIDDEN',
    );
    await write(owner, {
      action: 'im.members.role',
      chatId: GENERAL,
      userId: MEMBER,
      role: 'member',
    });
    await write(operator, { action: 'im.channel.slowmode', chatId: GENERAL, seconds: 10 });
    const sent = await write(member, send(GENERAL, 'first slow mode message'));
    await reject(member, send(GENERAL, 'second slow mode message'), 'IM_SLOWMODE', [
      operator,
      member,
    ]);
    const source = (await read(member)).messages[HELP]?.find(
      (message) => message.content.type !== 'service',
    );
    const forward: ImCommand = {
      action: 'im.messages.forward',
      chatId: GENERAL,
      fromChatId: HELP,
      messageIds: [source!.id],
    };
    await reject(member, forward, 'IM_SLOWMODE', [operator, member]);
    advance(10000);
    await write(member, forward);
    await write(operator, { action: 'im.members.remove', chatId: GENERAL, userId: 'u-baiyu' });
    expect(role(await read(operator), GENERAL, 'u-baiyu')).toBeUndefined();
    await write(operator, { action: 'im.members.ban', chatId: GENERAL, userId: MEMBER });
    await reject(member, send(GENERAL, 'after being banned'), 'IM_FORBIDDEN', [operator, member]);
    await reject(member, { action: 'im.members.join', chatId: GENERAL }, 'IM_FORBIDDEN', [
      operator,
      member,
    ]);
    expect(role(await read(member), HELP, MEMBER)).toBe('member');
    await write(operator, { action: 'im.channel.delete', chatId: GENERAL });
    for (const view of [operator, member, owner]) {
      const after = await read(view);
      expect(after.chats.some(({ id }) => id === GENERAL)).toBe(false);
      expect(after.memberships.some(({ chatId }) => chatId === GENERAL)).toBe(false);
      expect(after.communities.every((entry) => !entry.chatIds.includes(GENERAL))).toBe(true);
      expect(searchMessages(createImState(after), 'slow mode message')).toEqual([]);
    }
    await reject(
      operator,
      { action: 'im.messages.forward', chatId: HELP, fromChatId: GENERAL, messageIds: [sent.id!] },
      'IM_NOT_FOUND',
    );
    const ownerView = createImState(await read(owner));
    expect(ownerView.audit[0]).toMatchObject({
      action: 'im.channel.delete',
      chatId: GENERAL,
      actorId: 'me',
      packageId: PACK,
      communityId: INDIE,
    });
    expect(communityOperations(ownerView, INDIE)?.audit[0]).toEqual(ownerView.audit[0]);
  });

  it('builds an isolated snapshot, resets with the preview and omits IM for the capability-only scenario', async () => {
    const { operator } = setup();
    const snap = await read(operator);
    snap.chats.length = 0;
    snap.communities[0]!.chatIds.length = 0;
    expect((await read(operator)).communities[0]?.chatIds).toContain(GENERAL);
    await write(operator, {
      action: 'im.messages.announce',
      chatId: (await write(operator, channel)).id!,
      text: 'Only this run',
    });
    expect((await read(operator)).audit).toHaveLength(2);
    expect((await read(setup().operator)).audit).toEqual([]);
    const noCommunity = setup('nocommunity').operator;
    const hostShape = await status(noCommunity);
    expect(hostShape.community).toBeUndefined();
    expect(hostShape.node).toBeDefined();
    const response = await post(noCommunity, { action: 'im.messages.clear', chatId: ANNOUNCE });
    expect(await response.json()).toMatchObject({ error: { code: 'IM_FORBIDDEN' } });
    const malformed = await post(operator, {
      action: 'im.channel.slowmode',
      chatId: GENERAL,
      seconds: -1,
    });
    expect(await malformed.json()).toMatchObject({ error: { code: 'IM_INVALID_INPUT' } });
  });
});
