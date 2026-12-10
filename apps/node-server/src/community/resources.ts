import { DshError } from '@dsh-commons/protocol';
import { sql } from 'drizzle-orm';
import { conflict, forbidden, id, missing, one, rows, type Queryable } from './store.js';

export type Role = 'owner' | 'admin' | 'member';
export type PackageState = 'active' | 'paused' | 'retired';
export type Scope = 'create' | 'communities' | 'rooms';
export type Package = {
  id: string;
  owner_id: string;
  title: string;
  state: PackageState;
  version: number;
};
export type Space = {
  id: string;
  package_id: string;
  package_state: PackageState;
  title: string;
  description: string;
  slug: string;
  color: string;
  listed: boolean;
  join_policy: 'open' | 'invite';
  version: number;
  role: Role | null;
  member_state: 'active' | 'banned' | 'left' | null;
  node_operator_granted_at: Date | null;
};
export type Room = {
  id: string;
  position: string;
  package_id: string;
  package_state: PackageState;
  space_id: string | null;
  space_package_state: PackageState | null;
  space_member_state: Space['member_state'];
  title: string;
  description: string;
  color: string;
  kind: 'group' | 'channel';
  public_join: boolean;
  matrix_id: string | null;
  state: 'pending' | 'active' | 'archived' | 'deleted';
  encrypted: boolean;
  version: number;
  avatar_version: number;
  has_avatar: boolean;
  slow_seconds: number;
  clear_through: string;
  cleared_at: Date | null;
  pinned_id: string | null;
  role: Role | null;
  member_state: 'pending' | 'active' | 'left' | 'banned' | null;
  joined_through: string | null;
  last_sent: Date | null;
  reservation: string | null;
};
export type Message = {
  id: string;
  seq: string;
  author_id: string;
  matrix_event_id: string;
  text: string;
  announcement: boolean;
  reply_to_id: string | null;
  forwarded: boolean;
  created_at: Date;
  edited_at: Date | null;
};

export async function getPackage(tx: Queryable, packageId: string): Promise<Package> {
  const pack = await one<Package>(
    tx,
    sql`SELECT * FROM community_packages WHERE id = ${packageId}`,
  );
  if (!pack) throw missing();
  return pack;
}

export async function hasScope(tx: Queryable, packageId: string, actor: string, scope: Scope) {
  return Boolean(
    await one(
      tx,
      sql`SELECT 1 FROM community_packages p
    WHERE p.id = ${packageId} AND (p.owner_id = ${actor} OR EXISTS (
      SELECT 1 FROM community_delegations d WHERE d.package_id = p.id AND d.account_id = ${actor}
        AND d.expires_at > now() AND ${scope} = ANY(d.scopes)
    ))`,
    ),
  );
}

export async function getSpace(tx: Queryable, spaceId: string, actor?: string) {
  const space = await one<Space>(
    tx,
    sql`SELECT s.*, p.state AS package_state, m.role, m.state AS member_state, m.node_operator_granted_at
    FROM community_spaces s JOIN community_packages p ON p.id = s.package_id
    LEFT JOIN community_space_members m ON m.space_id = s.id AND m.account_id = ${actor ?? null}
    WHERE s.id = ${spaceId}`,
  );
  if (!space) throw missing();
  return space;
}

export function hasRootSpaceAccess(
  space: Pick<Space, 'package_state' | 'member_state'>,
  rootOperator: boolean,
) {
  return rootOperator && space.package_state === 'active' && space.member_state === 'active';
}

export async function manageSpace(
  tx: Queryable,
  space: Space,
  actor: string,
  rootOperator = false,
) {
  if (!hasRootSpaceAccess(space, rootOperator) && !(await canManageSpace(tx, space, actor))) {
    throw forbidden();
  }
}

export async function canManageSpace(
  tx: Queryable,
  space: Pick<Space, 'package_id' | 'role' | 'member_state' | 'node_operator_granted_at'>,
  actor: string,
  packageOwnerId?: string,
) {
  const owner = packageOwnerId ?? (await getPackage(tx, space.package_id)).owner_id;
  if (owner === actor && space.member_state !== 'banned') return true;
  return (
    space.member_state === 'active' &&
    (space.role === 'admin' || space.role === 'owner') &&
    (Boolean(space.node_operator_granted_at) ||
      (await hasScope(tx, space.package_id, actor, 'communities')))
  );
}

export async function getRoom(tx: Queryable, roomId: string, actor?: string) {
  const room = await one<Room>(tx, sql`${selectRooms(actor)} WHERE r.id = ${roomId}`);
  if (!room) throw missing();
  return room;
}

export function selectRooms(actor?: string) {
  return sql`
    SELECT r.*, p.state AS package_state, sp.state AS space_package_state,
      sm.state AS space_member_state, m.role, m.state AS member_state, m.joined_through, m.last_sent, m.reservation,
      COALESCE(a.version, 0) AS avatar_version, a.png IS NOT NULL AS has_avatar
    FROM community_rooms r JOIN community_packages p ON p.id = r.package_id
    LEFT JOIN community_room_avatars a ON a.room_id = r.id
    LEFT JOIN community_spaces s ON s.id = r.space_id
    LEFT JOIN community_packages sp ON sp.id = s.package_id
    LEFT JOIN community_space_members sm ON sm.space_id = r.space_id AND sm.account_id = ${actor ?? null}
    LEFT JOIN community_room_members m ON m.room_id = r.id AND m.account_id = ${actor ?? null}
  `;
}

export function withinSpace(room: Room) {
  return !room.space_id || room.space_member_state === 'active';
}

export function packagesActive(room: Room) {
  return (
    room.package_state === 'active' &&
    (!room.space_package_state || room.space_package_state === 'active')
  );
}

export function canReadRoom(room: Room) {
  return (
    !!room.matrix_id &&
    !room.encrypted &&
    (room.state === 'active' || room.state === 'archived') &&
    room.member_state === 'active' &&
    withinSpace(room)
  );
}

export function readRoom(room: Room) {
  if (!canReadRoom(room)) throw missing();
}

export async function manageRoom(tx: Queryable, room: Room, actor: string) {
  readRoom(room);
  if (room.role === 'member' || !(await hasScope(tx, room.package_id, actor, 'rooms')))
    throw forbidden();
}

export function active(state: PackageState) {
  if (state !== 'active') throw conflict('service package is paused or retired');
}

export function writable(room: Room) {
  if (room.state === 'archived') throw new DshError('IM_ROOM_ARCHIVED', 'the room is archived');
  if (!packagesActive(room)) throw conflict('service package is paused or retired');
}

export function checkVersion(actual: number, expected: number) {
  if (actual !== expected) throw conflict('resource version has changed');
}

export function visibleMessages(room: Room, actor: string) {
  return sql`m.room_id = ${room.id} AND m.deleted_at IS NULL
    AND m.seq > GREATEST(${room.clear_through}::bigint, ${room.joined_through ?? '0'}::bigint,
      COALESCE((SELECT v.clear_through FROM community_personal_views v
        WHERE v.account_id = ${actor} AND v.room_id = m.room_id), 0))
    AND NOT EXISTS (SELECT 1 FROM community_hidden_messages h
      WHERE h.account_id = ${actor} AND h.message_id = m.id)`;
}

export async function getVisibleMessages(tx: Queryable, room: Room, actor: string, ids: string[]) {
  const messages = await rows<Message>(
    tx,
    sql`SELECT m.* FROM community_messages m
    WHERE ${visibleMessages(room, actor)} AND m.id IN (${sql.join(ids, sql`,`)})`,
  );
  const byId = new Map(messages.map((message) => [message.id, message]));
  return ids.map((messageId) => {
    const message = byId.get(messageId);
    if (!message) throw missing();
    return message;
  });
}

export async function tail(tx: Queryable, roomId: string) {
  const row = await one<{ seq: string }>(
    tx,
    sql`SELECT COALESCE(max(seq), 0) AS seq
    FROM community_messages WHERE room_id = ${roomId}`,
  );
  return String(row?.seq ?? 0);
}

export type AuditTarget = {
  package_id: string;
  title: string;
  space_id?: string | null;
  room_id?: string | null;
};
export const forPackage = (pack: Package): AuditTarget => ({
  package_id: pack.id,
  title: pack.title,
});
export const forSpace = (space: Space): AuditTarget => ({
  package_id: space.package_id,
  title: space.title,
  space_id: space.id,
});
export const forRoom = (room: Room): AuditTarget => ({
  package_id: room.package_id,
  title: room.title,
  space_id: room.space_id,
  room_id: room.id,
});

export async function audit(
  tx: Queryable,
  actor: string,
  action: string,
  target: AuditTarget,
  operationId: string | null,
) {
  await tx.execute(sql`INSERT INTO community_audit (actor_id, operation_id, package_id, space_id, room_id, action, title)
    VALUES (${actor}, ${operationId}, ${target.package_id}, ${target.space_id ?? null}, ${target.room_id ?? null}, ${action}, ${target.title})`);
}

export async function enqueueRemoval(tx: Queryable, roomId: string, accountId: string) {
  await tx.execute(sql`INSERT INTO community_matrix_cleanup (room_id, account_id, generation)
    VALUES (${roomId}, ${accountId}, ${id()})
    ON CONFLICT (room_id, account_id) DO UPDATE SET generation = EXCLUDED.generation, run_after = now()`);
}

export async function revokeRoomMembers(tx: Queryable, predicate: ReturnType<typeof sql>) {
  const affected = await rows<{ room_id: string; account_id: string }>(
    tx,
    sql`
    UPDATE community_room_members m SET state = 'left', reservation = NULL,
      role = CASE WHEN m.role = 'owner' THEN 'owner' ELSE 'member' END
    FROM community_rooms r WHERE r.id = m.room_id
      AND m.state IN ('active', 'pending') AND (${predicate})
    RETURNING m.room_id, m.account_id
  `,
  );
  for (const member of affected) await enqueueRemoval(tx, member.room_id, member.account_id);
}

export async function queueRedaction(tx: Queryable, roomId: string, matrixEventId: string) {
  await tx.execute(sql`INSERT INTO community_redactions (room_id, event_id)
    VALUES (${roomId}, ${matrixEventId}) ON CONFLICT DO NOTHING`);
}
