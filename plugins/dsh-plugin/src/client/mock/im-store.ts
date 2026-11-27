import type { ImCommand, ImCommandReceipt, ImDiscoveryCommand } from '../im/commands.js';
import { chatTitle, localId, newMessage } from '../im/model.js';
import type {
  ImAuditEntry,
  ImAttachment,
  ImBootstrap,
  ImChat,
  ImCommunity,
  ImMe,
  ImMessage,
  ImPersonalChat,
  ImReaction,
  ImRole,
  ImServicePackage,
  ImUser,
} from '../im/types.js';
import { buildCommunity } from './community.js';
import { seedDiscoveryRooms } from './discovery-fixtures.js';
import type { MockSourceResponse } from './discovery-fixtures.js';
import {
  discoverySnapshot,
  hasSiteSession,
  initialDiscovery,
  performDiscovery,
} from './discovery-store.js';
import type { MockDiscoveryState } from './discovery-store.js';
import { MockImError } from './im-error.js';
import { isDiscoveryCommand, parseImCommand } from './im-input.js';

const PACKAGES: readonly (ImServicePackage & { ownerId: string })[] = [
  { id: 'pkg-indie', title: 'Indie Commons', ownerId: 'u-shenyi' },
  { id: 'pkg-ai-lab', title: 'AI Tools Lab', ownerId: 'u-ada' },
];

interface Grant {
  valid: boolean;
  create: string[];
  link: string[];
}

interface CommunityState {
  seed: ImBootstrap;
  discovery: MockDiscoveryState;
  people: Map<string, ImUser>;
  grants: Map<string, Grant>;
  communities: Map<string, Set<string>>;
  bans: Map<string, Set<string>>;
  personal: Map<string, Map<string, ImPersonalChat>>;
  unread: Map<string, Map<string, number>>;
  manuallyUnread: Map<string, Map<string, boolean>>;
  reactions: Map<string, Map<string, string[]>>;
  votes: Map<string, Map<string, string[]>>;
  lastSent: Map<string, Map<string, number>>;
  unpublished: Map<string, number>;
  audit: ImAuditEntry[];
}

function initialize(now: number, operator: boolean): CommunityState {
  const seed = structuredClone(buildCommunity(now));
  seedDiscoveryRooms(seed);
  const me = seed.me.id;
  const people = new Map(
    [...seed.users, { ...seed.me, online: true }].map((user) => [user.id, user]),
  );
  const grants = new Map<string, Grant>([
    [me, { valid: operator, create: ['pkg-indie', 'pkg-ai-lab'], link: ['comm-indie'] }],
    ['u-shenyi', { valid: true, create: [], link: ['comm-ai-lab'] }],
    ['u-ada', { valid: true, create: [], link: [] }],
    ['u-moqi', { valid: true, create: ['pkg-indie'], link: [] }],
    ['u-jianghe', { valid: false, create: ['pkg-indie'], link: ['comm-indie'] }],
  ]);
  for (const member of seed.memberships) {
    if (
      member.chatId === 'chat-general' &&
      ((member.userId === me && operator) || member.userId === 'u-jianghe')
    )
      member.role = 'admin';
  }

  const personal = new Map<string, ImPersonalChat>();
  const unread = new Map<string, Map<string, number>>();
  const unpublished = new Map<string, number>();
  for (const chat of seed.chats) {
    const known = seed.memberships.filter(({ chatId }) => chatId === chat.id).length;
    unpublished.set(
      chat.id,
      Math.max(0, (chat.memberCount ?? chat.subscriberCount ?? known) - known),
    );
    personal.set(chat.id, { pinned: chat.pinned, muted: chat.muted });
    unread.set(chat.id, new Map([[me, chat.unreadCount ?? 0]]));
  }
  return {
    seed,
    discovery: initialDiscovery(now),
    people,
    grants,
    personal: new Map([[me, personal]]),
    unread,
    manuallyUnread: new Map(
      seed.chats
        .filter(({ manuallyUnread }) => manuallyUnread)
        .map(({ id }) => [id, new Map([[me, true]])]),
    ),
    reactions: new Map(),
    votes: new Map(),
    unpublished,
    communities: new Map(
      seed.communities.map(({ id, ownerId, site }) => [
        id,
        new Set(site === undefined ? [me, ownerId] : [ownerId]),
      ]),
    ),
    bans: new Map(),
    lastSent: new Map(),
    audit: [],
  };
}

function actor(state: CommunityState, id: string): ImUser {
  const user = state.people.get(id);
  if (user === undefined) throw new MockImError('IM_FORBIDDEN');
  return user;
}

function account(person: ImUser): ImMe {
  const { id, name, color, username = '', bio = '' } = person;
  return { id, name, color, username, bio };
}

function creationPackages(state: CommunityState, id: string): ImServicePackage[] {
  const grant = state.grants.get(id);
  if (grant?.valid !== true) return [];
  return PACKAGES.filter((pack) => pack.ownerId === id || grant.create.includes(pack.id)).map(
    ({ id, title }) => ({ id, title }),
  );
}

function canLink(state: CommunityState, id: string, community: ImCommunity): boolean {
  const grant = state.grants.get(id);
  return grant?.valid === true && (community.ownerId === id || grant.link.includes(community.id));
}

function roleFor(state: CommunityState, id: string, chatId: string): ImRole | undefined {
  return state.seed.memberships.find((entry) => entry.chatId === chatId && entry.userId === id)
    ?.role;
}

function canManage(state: CommunityState, id: string, chat: ImChat): boolean {
  if (chat.kind === 'saved' || state.grants.get(id)?.valid !== true) return false;
  const role = roleFor(state, id, chat.id);
  return role === 'owner' || role === 'admin';
}

function canJoin(state: CommunityState, id: string, chat: ImChat): boolean {
  return (
    chat.kind !== 'saved' &&
    chat.isPublic === true &&
    chat.sharedArchived !== true &&
    state.bans.get(chat.id)?.has(id) !== true
  );
}

function room(state: CommunityState, id: string): ImChat {
  const chat = state.seed.chats.find((entry) => entry.id === id);
  if (chat === undefined) throw new MockImError('IM_NOT_FOUND');
  return chat;
}

function community(state: CommunityState, id: string): ImCommunity {
  const entry = state.seed.communities.find((item) => item.id === id);
  if (entry === undefined) throw new MockImError('IM_NOT_FOUND');
  return entry;
}

function setUserValue<T>(
  map: Map<string, Map<string, T>>,
  outer: string,
  userId: string,
  value: T,
): void {
  const values = map.get(outer) ?? new Map();
  values.set(userId, value);
  map.set(outer, values);
}

function canRead(state: CommunityState, id: string, chat: ImChat): boolean {
  return roleFor(state, id, chat.id) !== undefined;
}

function canAccessCommunity(
  state: CommunityState,
  id: string,
  clientId: string,
  entry: ImCommunity,
): boolean {
  return (
    entry.site === undefined ||
    (state.communities.get(entry.id)?.has(id) === true &&
      hasSiteSession(state.discovery, id, clientId, entry.site))
  );
}

function canAccessRoom(
  state: CommunityState,
  id: string,
  clientId: string,
  chatId: string,
): boolean {
  const entry = state.seed.communities.find(({ chatIds }) => chatIds.includes(chatId));
  return entry === undefined || canAccessCommunity(state, id, clientId, entry);
}

function reactionsFor(
  state: CommunityState,
  message: ImMessage,
  userId: string,
): ImReaction[] | undefined {
  const changes = state.reactions.get(message.id);
  if (!changes) {
    return userId === state.seed.me.id
      ? message.reactions
      : message.reactions?.map((reaction) => ({ ...reaction, mine: false }));
  }
  const reactions = new Map((message.reactions ?? []).map((value) => [value.emoji, { ...value }]));
  for (const [id, selection] of changes ?? []) {
    const before =
      id === state.seed.me.id
        ? (message.reactions ?? []).filter(({ mine }) => mine).map(({ emoji }) => emoji)
        : [];
    for (const emoji of new Set([...before, ...selection])) {
      const reaction = reactions.get(emoji) ?? { emoji, count: 0 };
      reaction.count += Number(selection.includes(emoji)) - Number(before.includes(emoji));
      reactions.set(emoji, reaction);
    }
  }
  return [...reactions.values()]
    .filter(({ count }) => count > 0)
    .map((reaction) => ({
      ...reaction,
      mine:
        changes?.get(userId)?.includes(reaction.emoji) ??
        (userId === state.seed.me.id && reaction.mine === true),
    }));
}

function snapshot(state: CommunityState, id: string, clientId: string, now: number): ImBootstrap {
  const user = actor(state, id);
  const { seed } = state;
  const personal = state.personal.get(id) ?? new Map<string, ImPersonalChat>();
  const credentialValid = state.grants.get(id)?.valid === true;
  const chats: ImChat[] = [];
  const memberships: ImBootstrap['memberships'] = [];
  const messages: ImBootstrap['messages'] = {};
  const pollIds = new Set<string>();
  const knownPeople = new Set<string>();
  for (const chat of seed.chats) {
    if (!canAccessRoom(state, id, clientId, chat.id)) continue;
    const joined = canRead(state, id, chat);
    const joinable = canJoin(state, id, chat);
    if (!joined && !joinable) continue;

    const roster = seed.memberships.filter(({ chatId }) => chatId === chat.id);
    const manages = canManage(state, id, chat);
    const total = (state.unpublished.get(chat.id) ?? 0) + roster.length;
    chats.push({
      ...chat,
      canJoin: !joined && joinable,
      memberCount: chat.kind === 'group' ? total : undefined,
      subscriberCount: chat.kind === 'channel' ? total : undefined,
      pinned: undefined,
      muted: undefined,
      unreadCount: joined ? (state.unread.get(chat.id)?.get(id) ?? 0) : 0,
      manuallyUnread: joined && state.manuallyUnread.get(chat.id)?.get(id) === true,
      ...(manages
        ? {
            bannedUserIds: [...(state.bans.get(chat.id) ?? [])],
            memberCandidates: [...state.people.values()],
          }
        : {}),
    });
    if (!joined) continue;
    memberships.push(...roster);
    for (const entry of roster) knownPeople.add(entry.userId);
    const history = (seed.messages[chat.id] ?? []).filter(
      (message) => !personal.get(chat.id)?.hiddenMessageIds?.includes(message.id),
    );
    if (personal.get(chat.id)?.hidden === true) continue;
    messages[chat.id] = history.map((message) => {
      knownPeople.add(message.senderId);
      if (message.content.type === 'contact') knownPeople.add(message.content.userId);
      if (message.content.type === 'poll') pollIds.add(message.content.pollId);
      return {
        ...message,
        delivery: message.senderId === id ? message.delivery : undefined,
        reactions: reactionsFor(state, message, id),
      };
    });
  }
  const visible = new Set(chats.map((chat) => chat.id));
  const communities = seed.communities
    .filter((entry) => canAccessCommunity(state, id, clientId, entry))
    .map((entry) => {
      knownPeople.add(entry.ownerId);
      const members = state.communities.get(entry.id);
      return {
        ...entry,
        chatIds: entry.chatIds.filter((chatId) => visible.has(chatId)),
        isMember: members?.has(id) === true,
        canAddChats: canLink(state, id, entry),
      };
    });
  const managed = new Set(
    chats.filter((chat) => canManage(state, id, chat)).map((chat) => chat.id),
  );
  const ownedPackages = new Set(
    PACKAGES.filter(({ ownerId }) => id === ownerId).map(({ id }) => id),
  );
  return structuredClone({
    ...seed,
    me: account(user),
    users: [...state.people.values()].filter(
      (entry) => entry.id !== id && knownPeople.has(entry.id),
    ),
    chats,
    memberships,
    messages,
    polls: Object.fromEntries(
      Object.entries(seed.polls)
        .filter(([pollId]) => pollIds.has(pollId))
        .map(([pollId, poll]) => [
          pollId,
          {
            ...poll,
            myVotes: state.votes.get(pollId)?.get(id) ?? (id === seed.me.id ? poll.myVotes : []),
          },
        ]),
    ),
    recentSearches: id === seed.me.id ? seed.recentSearches : [],
    communities,
    discovery: discoverySnapshot(
      state.discovery,
      id,
      clientId,
      (communityId) => state.communities.get(communityId)?.has(id) === true,
      now,
    ),
    personal: Object.fromEntries([...personal].filter(([chatId]) => visible.has(chatId))),
    permissions: { credentialValid, createPackages: creationPackages(state, id) },
    audit: credentialValid
      ? state.audit.filter(
          (entry) => managed.has(entry.chatId) || ownedPackages.has(entry.packageId),
        )
      : [],
  });
}

function addAudit(
  state: CommunityState,
  user: ImUser,
  chat: ImChat,
  action: ImCommand['action'],
  now: number,
  communityId: string | undefined,
): void {
  if (chat.packageId === undefined) return;
  state.audit.unshift({
    id: localId('im-audit'),
    actorId: user.id,
    actorName: user.name,
    at: new Date(now).toISOString(),
    packageId: chat.packageId,
    ...(communityId === undefined ? {} : { communityId }),
    chatId: chat.id,
    chatTitle: chatTitle(chat),
    action,
  });
}

function requireCreate(state: CommunityState, id: string, packageId: string): void {
  if (!creationPackages(state, id).some((pack) => pack.id === packageId)) {
    throw new MockImError('IM_FORBIDDEN');
  }
}

function requireActive(chat: ImChat): void {
  if (chat.sharedArchived === true) throw new MockImError('IM_ROOM_ARCHIVED');
}

function requireSend(state: CommunityState, id: string, chat: ImChat, now: number): void {
  const role = roleFor(state, id, chat.id);
  if (chat.kind === 'channel' || role === undefined) throw new MockImError('IM_FORBIDDEN');
  requireActive(chat);
  const seconds = chat.slowmodeSeconds ?? 0;
  const last = state.lastSent.get(chat.id)?.get(id);
  if (role === 'member' && seconds > 0 && last !== undefined) {
    const remaining = seconds - (now - last) / 1000;
    if (remaining > 0) throw new MockImError('IM_SLOWMODE', { seconds: Math.ceil(remaining) });
  }
}

function messageRows(state: CommunityState, chatId: string): ImMessage[] {
  return state.seed.messages[chatId] ?? [];
}

function requireMessages(state: CommunityState, chatId: string, ids: string[]): ImMessage[] {
  const messages = messageRows(state, chatId);
  return [...new Set(ids)].map((id) => {
    const found = messages.find((message) => message.id === id);
    if (found === undefined) throw new MockImError('IM_NOT_FOUND');
    return found;
  });
}

function appendMessages(
  state: CommunityState,
  chat: ImChat,
  author: string,
  rows: ImMessage[],
  now: number,
): void {
  state.seed.messages[chat.id] = [...messageRows(state, chat.id), ...rows];
  for (const { chatId, userId } of state.seed.memberships) {
    if (chatId !== chat.id) continue;
    const before = state.unread.get(chatId)?.get(userId) ?? 0;
    setUserValue(state.unread, chatId, userId, userId === author ? 0 : before + rows.length);
  }
  setUserValue(state.lastSent, chat.id, author, now);
  setUserValue(state.manuallyUnread, chat.id, author, false);
}

function updateCommunityMembership(
  state: CommunityState,
  id: string,
  entry: ImCommunity,
  join: boolean,
): void {
  if (!join && id === entry.ownerId) throw new MockImError('IM_CONFLICT');
  const members = state.communities.get(entry.id) ?? new Set<string>();
  if (join && !members.has(id)) {
    members.add(id);
    entry.memberCount++;
  } else if (!join && members.delete(id)) {
    entry.memberCount--;
  }
  state.communities.set(entry.id, members);
}

function updateRoomMembership(
  state: CommunityState,
  id: string,
  chat: ImChat,
  join: boolean,
): void {
  const role = roleFor(state, id, chat.id);
  if (join) {
    if (!canJoin(state, id, chat)) throw new MockImError('IM_FORBIDDEN');
    if (role === undefined)
      state.seed.memberships.push({ chatId: chat.id, userId: id, role: 'member' });
  } else {
    if (chat.kind === 'saved' || role === 'owner') throw new MockImError('IM_CONFLICT');
    if (role === undefined) throw new MockImError('IM_FORBIDDEN');
    removeMember(state, chat.id, id);
  }
}

function removeMember(state: CommunityState, chatId: string, userId: string): void {
  state.seed.memberships = state.seed.memberships.filter(
    (entry) => entry.chatId !== chatId || entry.userId !== userId,
  );
  state.unread.get(chatId)?.delete(userId);
  state.manuallyUnread.get(chatId)?.delete(userId);
}

function deleteRoom(state: CommunityState, chat: ImChat): void {
  state.seed.chats = state.seed.chats.filter(({ id }) => id !== chat.id);
  state.seed.memberships = state.seed.memberships.filter(({ chatId }) => chatId !== chat.id);
  for (const entry of state.seed.communities) {
    entry.chatIds = entry.chatIds.filter((id) => id !== chat.id);
  }
  delete state.seed.messages[chat.id];
  state.bans.delete(chat.id);
  state.unread.delete(chat.id);
  state.lastSent.delete(chat.id);
  state.unpublished.delete(chat.id);
  for (const entries of state.personal.values()) entries.delete(chat.id);
}

function changeRoom(
  state: CommunityState,
  user: ImUser,
  chat: ImChat,
  command: ImCommand,
  now: number,
): string | undefined {
  if (!canManage(state, user.id, chat)) throw new MockImError('IM_FORBIDDEN');
  switch (command.action) {
    case 'im.channel.update': {
      const { title, description, color, kind } = command;
      Object.assign(chat, { title, description, color, kind });
      return;
    }
    case 'im.channel.move': {
      const source = state.seed.communities.find((entry) => entry.chatIds.includes(chat.id));
      const target =
        command.communityId === null ? undefined : community(state, command.communityId);
      if (
        (source !== undefined && !canLink(state, user.id, source)) ||
        (target !== undefined && !canLink(state, user.id, target))
      ) {
        throw new MockImError('IM_FORBIDDEN');
      }
      if (source !== target) {
        if (source !== undefined) source.chatIds = source.chatIds.filter((id) => id !== chat.id);
        target?.chatIds.push(chat.id);
      }
      return;
    }
    case 'im.channel.archive':
      chat.sharedArchived = command.archived;
      return;
    case 'im.channel.delete':
      deleteRoom(state, chat);
      return;
    case 'im.channel.slowmode':
      if (chat.kind !== 'group') throw new MockImError('IM_CONFLICT');
      chat.slowmodeSeconds = command.seconds;
      return;
    case 'im.members.add': {
      if (!('userId' in command)) throw new MockImError('IM_INVALID_INPUT');
      if (!state.people.has(command.userId)) throw new MockImError('IM_NOT_FOUND');
      if (
        state.bans.get(chat.id)?.has(command.userId) === true ||
        roleFor(state, command.userId, chat.id) !== undefined
      )
        throw new MockImError('IM_CONFLICT');
      state.seed.memberships.push({ chatId: chat.id, userId: command.userId, role: 'member' });
      return;
    }
    case 'im.members.remove':
    case 'im.members.ban': {
      const role = roleFor(state, command.userId, chat.id);
      if (role !== 'member') throw new MockImError('IM_FORBIDDEN');
      removeMember(state, chat.id, command.userId);
      if (command.action === 'im.members.ban') {
        const banned = state.bans.get(chat.id) ?? new Set<string>();
        banned.add(command.userId);
        state.bans.set(chat.id, banned);
      }
      return;
    }
    case 'im.members.role': {
      const member = state.seed.memberships.find(
        (entry) => entry.chatId === chat.id && entry.userId === command.userId,
      );
      if (roleFor(state, user.id, chat.id) !== 'owner' || member?.role === 'owner') {
        throw new MockImError('IM_FORBIDDEN');
      }
      if (member === undefined) throw new MockImError('IM_NOT_FOUND');
      member.role = command.role;
      return;
    }
    case 'im.messages.announce': {
      if (chat.kind !== 'channel') throw new MockImError('IM_CONFLICT');
      requireActive(chat);
      const message = newMessage({
        chatId: chat.id,
        senderId: '',
        content: { type: 'text', text: command.text },
        at: new Date(now).toISOString(),
      });
      appendMessages(state, chat, user.id, [message], now);
      return message.id;
    }
    case 'im.messages.pin': {
      if (command.messageId !== null) requireMessages(state, chat.id, [command.messageId]);
      for (const message of messageRows(state, chat.id))
        message.pinned = message.id === command.messageId;
      return;
    }
    case 'im.messages.delete': {
      const removed = new Set(
        requireMessages(state, chat.id, command.messageIds).map(({ id }) => id),
      );
      state.seed.messages[chat.id] = messageRows(state, chat.id).filter(
        ({ id }) => !removed.has(id),
      );
      return;
    }
    case 'im.messages.clear':
      state.seed.messages[chat.id] = [];
      state.unread.delete(chat.id);
      state.manuallyUnread.delete(chat.id);
      return;
    default:
      throw new MockImError('IM_INVALID_INPUT');
  }
}

function updatePersonal(
  state: CommunityState,
  id: string,
  chat: ImChat,
  command: Extract<ImCommand, { action: 'im.personal.update' }>,
): void {
  if (!canRead(state, id, chat) && !canJoin(state, id, chat)) throw new MockImError('IM_FORBIDDEN');
  const previous = state.personal.get(id)?.get(chat.id) ?? {};
  const change = ((): ImPersonalChat => {
    switch (command.operation) {
      case 'pin':
        return { pinned: command.value };
      case 'mute':
        return { muted: command.value };
      case 'archive':
        return { archived: command.value, ...(command.value ? { pinned: false } : {}) };
      case 'hide':
        return { hidden: true };
      case 'read':
        requireMessages(state, chat.id, [command.messageId]);
        setUserValue(state.unread, chat.id, id, 0);
        setUserValue(state.manuallyUnread, chat.id, id, false);
        return {};
      case 'mark-unread':
        setUserValue(state.manuallyUnread, chat.id, id, true);
        return {};
      case 'mark-read':
        setUserValue(state.unread, chat.id, id, 0);
        setUserValue(state.manuallyUnread, chat.id, id, false);
        return {};
      case 'clear':
      case 'hide-messages': {
        if (!canRead(state, id, chat)) throw new MockImError('IM_FORBIDDEN');
        const rows =
          command.operation === 'hide-messages'
            ? requireMessages(state, chat.id, command.messageIds)
            : messageRows(state, chat.id);
        return {
          hiddenMessageIds: [
            ...new Set([...(previous.hiddenMessageIds ?? []), ...rows.map((row) => row.id)]),
          ],
        };
      }
    }
  })();
  setUserValue(state.personal, id, chat.id, { ...previous, ...change });
  if (command.operation === 'clear') {
    setUserValue(state.unread, chat.id, id, 0);
    setUserValue(state.manuallyUnread, chat.id, id, false);
  }
}

function perform(
  state: CommunityState,
  user: ImUser,
  clientId: string,
  command: Exclude<ImCommand, ImDiscoveryCommand>,
  now: number,
  attachments?: ImAttachment[],
): string | undefined {
  const { id } = user;
  if (command.action === 'im.community.create') {
    requireCreate(state, id, command.packageId);
    const { title, description, color, packageId } = command;
    const entry: ImCommunity = {
      id: localId('community'),
      title,
      description,
      color,
      packageId,
      ownerId: id,
      memberCount: 1,
      chatIds: [],
      isMember: true,
      canAddChats: true,
    };
    state.seed.communities.push(entry);
    state.communities.set(entry.id, new Set([id]));
    return entry.id;
  }
  if (command.action === 'im.community.join' || command.action === 'im.community.leave') {
    const entry = community(state, command.communityId);
    const joining = command.action === 'im.community.join';
    if (entry.site !== undefined && (joining || !canAccessCommunity(state, id, clientId, entry))) {
      throw new MockImError('IM_FORBIDDEN');
    }
    updateCommunityMembership(state, id, entry, joining);
    return;
  }
  if (command.action === 'im.channel.create') {
    requireCreate(state, id, command.packageId);
    const target =
      command.communityId === undefined ? undefined : community(state, command.communityId);
    if (
      target !== undefined &&
      (target.packageId !== command.packageId || !canLink(state, id, target))
    ) {
      throw new MockImError('IM_FORBIDDEN');
    }
    const { title, kind, description, color, packageId, isPublic } = command;
    const chat: ImChat = {
      id: localId('chat'),
      title,
      kind,
      description,
      color,
      packageId,
      isPublic,
      createdAt: new Date(now).toISOString(),
    };
    state.seed.chats.push(chat);
    state.seed.memberships.push({ chatId: chat.id, userId: id, role: 'owner' });
    target?.chatIds.push(chat.id);
    addAudit(state, user, chat, command.action, now, target?.id);
    return chat.id;
  }
  if (!('chatId' in command)) throw new MockImError('IM_INVALID_INPUT');
  const chat = room(state, command.chatId);
  if (!canAccessRoom(state, id, clientId, chat.id)) throw new MockImError('IM_FORBIDDEN');
  switch (command.action) {
    case 'im.members.join':
    case 'im.members.leave':
      updateRoomMembership(state, id, chat, command.action === 'im.members.join');
      return;
    case 'im.personal.update':
      updatePersonal(state, id, chat, command);
      return;
    case 'im.messages.send': {
      requireSend(state, id, chat, now);
      if (command.content.type === 'text' && !command.content.text && !attachments?.length)
        throw new MockImError('IM_INVALID_INPUT');
      if (command.replyToId !== undefined) requireMessages(state, chat.id, [command.replyToId]);
      if (command.content.type === 'contact' && !state.people.has(command.content.userId)) {
        throw new MockImError('IM_NOT_FOUND');
      }
      if (command.content.type === 'poll') {
        const { poll } = command;
        if (
          poll === undefined ||
          poll.id !== command.content.pollId ||
          Object.hasOwn(state.seed.polls, poll.id)
        ) {
          throw new MockImError('IM_INVALID_INPUT');
        }
        if (
          new Set(poll.options.map((option) => option.id)).size !== poll.options.length ||
          (poll.correctOptionId !== undefined &&
            !poll.options.some((option) => option.id === poll.correctOptionId))
        ) {
          throw new MockImError('IM_INVALID_INPUT');
        }
        state.seed.polls = { ...state.seed.polls, [poll.id]: poll };
      }
      const message = newMessage({
        chatId: chat.id,
        senderId: id,
        content: command.content,
        replyToId: command.replyToId,
        delivery: 'sent',
        at: new Date(now).toISOString(),
      });
      if (attachments?.length) message.attachments = attachments;
      appendMessages(state, chat, id, [message], now);
      return message.id;
    }
    case 'im.messages.edit': {
      if (chat.kind === 'channel' || !canRead(state, id, chat))
        throw new MockImError('IM_FORBIDDEN');
      requireActive(chat);
      const [message] = requireMessages(state, chat.id, [command.messageId]);
      if (message?.senderId !== id || message.content.type !== 'text')
        throw new MockImError('IM_FORBIDDEN');
      message.content = { type: 'text', text: command.text };
      message.editedAt = new Date(now).toISOString();
      return message.id;
    }
    case 'im.messages.react': {
      if (!canRead(state, id, chat)) throw new MockImError('IM_FORBIDDEN');
      requireActive(chat);
      const [message] = requireMessages(state, chat.id, [command.messageId]);
      if (!message) throw new MockImError('IM_NOT_FOUND');
      const selected = new Set(
        reactionsFor(state, message, id)
          ?.filter(({ mine }) => mine)
          .map(({ emoji }) => emoji),
      );
      if (command.selected) selected.add(command.emoji);
      else selected.delete(command.emoji);
      setUserValue(state.reactions, message.id, id, [...selected]);
      return message.id;
    }
    case 'im.messages.vote': {
      if (!canRead(state, id, chat)) throw new MockImError('IM_FORBIDDEN');
      requireActive(chat);
      const [message] = requireMessages(state, chat.id, [command.messageId]);
      const poll = message?.content.type === 'poll' && state.seed.polls[message.content.pollId];
      if (!poll || poll.closed) throw new MockImError('IM_NOT_FOUND');
      const options = new Set(command.choices.map((index) => poll.options[index]?.id));
      if (options.has(undefined) || (!poll.multiple && options.size > 1))
        throw new MockImError('IM_INVALID_INPUT');
      const before =
        state.votes.get(poll.id)?.get(id) ?? (id === state.seed.me.id ? poll.myVotes : []);
      for (const option of poll.options)
        option.votes += Number(options.has(option.id)) - Number(before.includes(option.id));
      setUserValue(
        state.votes,
        poll.id,
        id,
        poll.options.filter(({ id }) => options.has(id)).map(({ id }) => id),
      );
      return message.id;
    }
    case 'im.messages.poll': {
      const { question, options, multiple, anonymous } = command.poll;
      const pollId = localId('poll');
      return perform(
        state,
        user,
        clientId,
        {
          action: 'im.messages.send',
          chatId: chat.id,
          content: { type: 'poll', pollId },
          poll: {
            id: pollId,
            question,
            multiple,
            anonymous,
            quiz: false,
            myVotes: [],
            options: options.map((text, index) => ({ id: `${pollId}-${index}`, text, votes: 0 })),
          },
        },
        now,
      );
    }
    case 'im.messages.forward': {
      requireSend(state, id, chat, now);
      const source = room(state, command.fromChatId);
      if (!canAccessRoom(state, id, clientId, source.id) || !canRead(state, id, source)) {
        throw new MockImError('IM_FORBIDDEN');
      }
      const history = requireMessages(state, source.id, command.messageIds);
      if (history.some((message) => message.content.type === 'service'))
        throw new MockImError('IM_INVALID_INPUT');
      const messages = history.map((message) =>
        newMessage({
          chatId: chat.id,
          senderId: id,
          content: message.content,
          delivery: 'sent',
          forwardedFrom:
            message.forwardedFrom ??
            (message.senderId === ''
              ? chatTitle(source)
              : (state.people.get(message.senderId)?.name ?? message.senderId)),
          at: new Date(now).toISOString(),
        }),
      );
      appendMessages(state, chat, id, messages, now);
      return messages[0]?.id;
    }
    default: {
      const source = state.seed.communities.find((entry) => entry.chatIds.includes(chat.id));
      const result = changeRoom(state, user, chat, command, now);
      const communityId =
        source?.id ??
        (command.action === 'im.channel.move' ? (command.communityId ?? undefined) : undefined);
      addAudit(state, user, chat, command.action, now, communityId);
      return result;
    }
  }
}

export interface MockCommunity {
  defaultIdentity: string;
  read(identityId: string, clientId: string): ImBootstrap;
  execute(
    identityId: string,
    clientId: string,
    input: unknown,
    attachments?: ImAttachment[],
  ): ImCommandReceipt;
}

/** Bind multiple preview transports to a single transactional in-memory store. */
export function createMockCommunity(
  operator = true,
  clock: () => number = Date.now,
  sourceResponse: () => MockSourceResponse = () => 'ready',
): MockCommunity {
  let state = initialize(clock(), operator);
  return {
    defaultIdentity: state.seed.me.id,
    read: (identityId, clientId) => snapshot(state, identityId, clientId, clock()),
    execute(identityId, clientId, input, attachments) {
      const command = parseImCommand(input);
      if (command === null) throw new MockImError('IM_INVALID_INPUT');
      const draft = structuredClone(state);
      const user = actor(draft, identityId);
      const now = clock();
      const id = isDiscoveryCommand(command)
        ? performDiscovery(
            draft.discovery,
            identityId,
            clientId,
            command,
            now,
            sourceResponse(),
            (communityId) => draft.communities.get(communityId)?.has(identityId) === true,
            (communityId) =>
              updateCommunityMembership(draft, identityId, community(draft, communityId), true),
          )
        : perform(draft, user, clientId, command, now, attachments);
      state = draft;
      return id === undefined ? { ok: true } : { ok: true, id };
    },
  };
}
