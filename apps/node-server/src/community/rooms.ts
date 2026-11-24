import type { CommunityCommand } from '@dsh-commons/protocol/community';
import { sql } from 'drizzle-orm';
import {
  active,
  checkVersion,
  enqueueRemoval,
  getPackage,
  getRoom,
  getSpace,
  hasScope,
  manageRoom,
  manageSpace,
  packagesActive,
  readRoom,
  revokeRoomMembers,
  tail,
  withinSpace,
  writable,
  type Room,
} from './resources.js';
import { assertAccount } from './spaces.js';
import { conflict, forbidden, id, missing, one, type Queryable } from './store.js';
import {
  applyLocalMessage,
  authorizeMessage,
  prepareMessages,
  type Draft,
  type MessageCommand,
} from './timeline.js';

export type RoomCommand = Exclude<Extract<CommunityCommand, { chatId: string }>, MessageCommand>;
export type CreateRoom = Extract<CommunityCommand, { action: 'im.channel.create' }>;
export type Work =
  | { kind: 'create'; roomId: string; reservation: string }
  | { kind: 'join'; roomId: string; userId: string; reservation: string }
  | { kind: 'update'; roomId: string }
  | { kind: 'deliver'; roomId: string; drafts: Draft[] };
type RoomResult = { id: string; work?: Work };

export function roomNeedsOperator(command: RoomCommand | MessageCommand) {
  return ![
    'im.members.join',
    'im.members.leave',
    'im.messages.send',
    'im.messages.forward',
    'im.messages.edit',
    'im.messages.poll',
    'im.messages.react',
    'im.messages.vote',
    'im.personal.update',
  ].includes(command.action);
}

export async function authorizeCreate(
  tx: Queryable,
  actor: string,
  command: CreateRoom,
  requireActive: boolean,
) {
  const pack = await getPackage(tx, command.packageId);
  if (!(await hasScope(tx, pack.id, actor, 'create'))) throw forbidden();
  if (requireActive) active(pack.state);
  if (command.communityId) {
    const space = await getSpace(tx, command.communityId, actor);
    if (space.package_id !== pack.id || space.member_state !== 'active') throw forbidden();
    await manageSpace(tx, space, actor);
  }
  return { package_id: pack.id, title: command.title, space_id: command.communityId };
}

export async function reserveRoom(
  tx: Queryable,
  actor: string,
  command: CreateRoom,
): Promise<RoomResult> {
  await authorizeCreate(tx, actor, command, true);
  const roomId = id();
  const reservation = id();
  await tx.execute(sql`INSERT INTO community_rooms (id, package_id, space_id, title, description, color, kind, public_join, state)
    VALUES (${roomId}, ${command.packageId}, ${command.communityId ?? null}, ${command.title}, ${command.description},
      ${command.color}, ${command.kind}, ${command.isPublic}, 'pending')`);
  await tx.execute(sql`INSERT INTO community_room_members (room_id, account_id, role, state, reservation)
    VALUES (${roomId}, ${actor}, 'owner', 'pending', ${reservation})`);
  return { id: roomId, work: { kind: 'create', roomId, reservation } };
}

export async function authorizeRoom(
  tx: Queryable,
  actor: string,
  room: Room,
  command: RoomCommand | MessageCommand,
  replay = false,
) {
  if (command.action === 'im.members.join') {
    assertJoin(room, replay, room.public_join || room.role === 'owner' || replay);
    return;
  }
  if (command.action === 'im.members.leave') {
    if (
      room.member_state === 'banned' ||
      room.state === 'deleted' ||
      (!replay && room.member_state !== 'pending' && room.member_state !== 'active')
    )
      throw missing();
    return;
  }
  if (command.action === 'im.channel.delete' && replay && room.state === 'deleted') {
    if (
      room.role === 'member' ||
      !room.role ||
      !(await hasScope(tx, room.package_id, actor, 'rooms'))
    )
      throw missing();
    return;
  }
  if (roomNeedsOperator(command)) await manageRoom(tx, room, actor);
  else readRoom(room);
}

function assertJoin(room: Room, alreadyAccepted: boolean, allowed: boolean) {
  if (
    !room.matrix_id ||
    room.state === 'deleted' ||
    !withinSpace(room) ||
    room.encrypted ||
    room.member_state === 'banned'
  )
    throw missing();
  if (room.member_state === 'active') return;
  if (!allowed) throw missing();
  if (!alreadyAccepted && room.member_state === 'pending')
    throw conflict('membership change is already pending');
  writable(room);
}

export async function validateRoomWork(
  tx: Queryable,
  actor: string,
  command: CreateRoom | RoomCommand | MessageCommand,
  work: Work,
  submittedAt: Date,
) {
  const room = await getRoom(tx, work.roomId, actor);
  if (command.action === 'im.channel.create') {
    await authorizeCreate(tx, actor, command, true);
    if (room.state !== 'pending' || work.kind !== 'create' || room.reservation !== work.reservation)
      throw missing();
    return room;
  }
  await authorizeRoom(tx, actor, room, command, true);
  if (work.kind === 'join') {
    const target = await getRoom(tx, room.id, work.userId);
    assertJoin(
      target,
      true,
      command.action === 'im.members.add' || target.public_join || target.role === 'owner',
    );
    if (target.reservation !== work.reservation)
      throw conflict('membership reservation was withdrawn');
  }
  if (command.action === 'im.channel.update') {
    if (!packagesActive(room)) throw conflict('service package is paused or retired');
    checkVersion(room.version, command.expectedVersion);
  }
  if (work.kind === 'deliver') {
    if (room.cleared_at && new Date(room.cleared_at).getTime() >= new Date(submittedAt).getTime()) {
      throw conflict('room history changed before delivery');
    }
    await authorizeMessage(tx, actor, room, command as MessageCommand);
    const media = work.drafts.flatMap((draft) => draft.mediaIds);
    if (
      media.length &&
      (await one(
        tx,
        sql`SELECT 1 FROM community_uploads
      WHERE id IN (${sql.join(media, sql`,`)}) AND deleting`,
      ))
    )
      throw missing();
  }
  return room;
}

export async function applyRoom(
  tx: Queryable,
  actor: string,
  room: Room,
  command: RoomCommand | MessageCommand,
): Promise<RoomResult> {
  await authorizeRoom(tx, actor, room, command);
  switch (command.action) {
    case 'im.channel.update':
      if (!packagesActive(room)) throw conflict('service package is paused or retired');
      checkVersion(room.version, command.expectedVersion);
      await ensureNoPendingUpdate(tx, room);
      return { id: room.id, work: { kind: 'update', roomId: room.id } };
    case 'im.channel.move':
      checkVersion(room.version, command.expectedVersion);
      await ensureNoPendingUpdate(tx, room);
      await moveRoom(tx, actor, room, command.communityId);
      break;
    case 'im.channel.archive':
      if (!packagesActive(room)) throw conflict('service package is paused or retired');
      checkVersion(room.version, command.expectedVersion);
      await ensureNoPendingUpdate(tx, room);
      await tx.execute(sql`UPDATE community_rooms SET state = ${command.archived ? 'archived' : 'active'},
        version = version + 1 WHERE id = ${room.id}`);
      break;
    case 'im.channel.delete':
      checkVersion(room.version, command.expectedVersion);
      await tx.execute(sql`UPDATE community_rooms SET state = 'deleted', pinned_id = NULL,
        version = version + 1 WHERE id = ${room.id}`);
      await revokeRoomMembers(tx, sql`r.id = ${room.id}`);
      await tx.execute(sql`INSERT INTO community_redactions (room_id, event_id)
        SELECT room_id, matrix_event_id FROM community_messages WHERE room_id = ${room.id} ON CONFLICT DO NOTHING`);
      break;
    case 'im.channel.slowmode':
      if (!packagesActive(room)) throw conflict('service package is paused or retired');
      checkVersion(room.version, command.expectedVersion);
      await ensureNoPendingUpdate(tx, room);
      if (room.kind !== 'group') throw forbidden();
      await tx.execute(sql`UPDATE community_rooms SET slow_seconds = ${command.seconds},
        version = version + 1 WHERE id = ${room.id}`);
      break;
    case 'im.members.join':
      return reserveMember(tx, room, actor);
    case 'im.members.add': {
      await assertAccount(tx, command.userId);
      const target = await getRoom(tx, room.id, command.userId);
      assertJoin(target, false, true);
      return reserveMember(tx, target, command.userId);
    }
    case 'im.members.leave':
      await removeMember(tx, room, actor, 'left', true);
      break;
    case 'im.members.remove':
    case 'im.members.ban': {
      await assertAccount(tx, command.userId);
      const target = await getRoom(tx, room.id, command.userId);
      await removeMember(
        tx,
        target,
        command.userId,
        command.action === 'im.members.ban' ? 'banned' : 'left',
        false,
      );
      break;
    }
    case 'im.members.role': {
      if (!packagesActive(room)) throw conflict('service package is paused or retired');
      if (room.role !== 'owner') throw forbidden();
      const updated = await one(
        tx,
        sql`UPDATE community_room_members SET role = ${command.role}
        WHERE room_id = ${room.id} AND account_id = ${command.userId} AND state = 'active' AND role <> 'owner'
        RETURNING account_id`,
      );
      if (!updated) throw missing();
      break;
    }
    default: {
      if (
        ['im.messages.pin', 'im.messages.delete', 'im.messages.clear'].includes(command.action) &&
        !packagesActive(room)
      ) {
        throw conflict('service package is paused or retired');
      }
      if (command.action === 'im.messages.pin' || command.action === 'im.messages.clear') {
        await ensureNoPendingUpdate(tx, room);
      }
      const sources = await authorizeMessage(tx, actor, room, command);
      const drafts = await prepareMessages(tx, actor, room, command, sources);
      if (drafts) return { id: drafts[0]!.id, work: { kind: 'deliver', roomId: room.id, drafts } };
      await applyLocalMessage(tx, actor, room, command);
    }
  }
  return { id: room.id };
}

async function ensureNoPendingUpdate(tx: Queryable, room: Room) {
  if (
    await one(
      tx,
      sql`SELECT 1 FROM community_operations WHERE queue_key = ${room.id}
    AND state = 'pending' AND command->>'action' = 'im.channel.update'`,
    )
  ) {
    throw conflict('room update is awaiting Matrix confirmation');
  }
}

async function moveRoom(tx: Queryable, actor: string, room: Room, spaceId: string | null) {
  active(room.package_state);
  if (room.space_id) await manageSpace(tx, await getSpace(tx, room.space_id, actor), actor);
  const destination = spaceId ? await getSpace(tx, spaceId, actor) : undefined;
  if (destination) {
    active(destination.package_state);
    await manageSpace(tx, destination, actor);
    if (destination.member_state !== 'active') throw forbidden();
  }
  await tx.execute(sql`UPDATE community_rooms SET space_id = ${spaceId}, position = DEFAULT,
    version = version + 1 WHERE id = ${room.id}`);
  if (spaceId) {
    await revokeRoomMembers(
      tx,
      sql`r.id = ${room.id} AND NOT EXISTS (
      SELECT 1 FROM community_space_members s WHERE s.space_id = ${spaceId}
        AND s.account_id = m.account_id AND s.state = 'active'
    )`,
    );
  }
}

async function reserveMember(tx: Queryable, room: Room, actor: string): Promise<RoomResult> {
  if (room.member_state === 'active') return { id: room.id };
  const reservation = id();
  await tx.execute(sql`INSERT INTO community_room_members (room_id, account_id, role, state, reservation)
    VALUES (${room.id}, ${actor}, 'member', 'pending', ${reservation})
    ON CONFLICT (room_id, account_id) DO UPDATE SET state = 'pending', reservation = EXCLUDED.reservation`);
  return { id: room.id, work: { kind: 'join', roomId: room.id, userId: actor, reservation } };
}

async function removeMember(
  tx: Queryable,
  room: Room,
  userId: string,
  state: 'left' | 'banned',
  self: boolean,
) {
  if (room.role === 'owner') throw conflict('the sole room owner cannot leave or be removed');
  if (!self && room.role === 'admin') throw forbidden();
  if (state === 'left' && room.member_state !== 'active' && room.member_state !== 'pending')
    throw missing();
  await tx.execute(sql`INSERT INTO community_room_members (room_id, account_id, role, state)
    VALUES (${room.id}, ${userId}, 'member', ${state})
    ON CONFLICT (room_id, account_id) DO UPDATE SET role = 'member', state = EXCLUDED.state, reservation = NULL`);
  await enqueueRemoval(tx, room.id, userId);
}

export async function confirmMember(
  tx: Queryable,
  roomId: string,
  accountId: string,
  reservation: string,
) {
  const target = await getRoom(tx, roomId, accountId);
  if (
    target.reservation === reservation &&
    withinSpace(target) &&
    target.state !== 'deleted' &&
    !target.encrypted
  ) {
    await tx.execute(sql`UPDATE community_room_members SET state = 'active', reservation = NULL,
      joined_through = ${await tail(tx, roomId)}::bigint, joined_at = clock_timestamp()
      WHERE room_id = ${roomId} AND account_id = ${accountId}`);
    await tx.execute(
      sql`DELETE FROM community_matrix_cleanup WHERE room_id = ${roomId} AND account_id = ${accountId}`,
    );
    return true;
  } else {
    await enqueueRemoval(tx, roomId, accountId);
    return false;
  }
}

export async function cancelRoomWork(tx: Queryable, work: Work, actor: string) {
  if (work.kind === 'create') {
    await tx.execute(
      sql`UPDATE community_rooms SET state = 'deleted' WHERE id = ${work.roomId} AND state = 'pending'`,
    );
  }
  if (work.kind === 'create' || work.kind === 'join') {
    const account = work.kind === 'create' ? actor : work.userId;
    await tx.execute(sql`UPDATE community_room_members SET state = 'left', reservation = NULL WHERE room_id = ${work.roomId}
      AND account_id = ${account} AND reservation = ${work.reservation}`);
    await enqueueRemoval(tx, work.roomId, account);
  }
}
