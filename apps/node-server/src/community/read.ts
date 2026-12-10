import { createHmac } from 'node:crypto';
import { DshError, constantTimeEqual } from '@dsh-commons/protocol';
import { COMMUNITY_VERSION } from '@dsh-commons/protocol/community';
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { fileTypeFromBuffer } from 'file-type';
import { DbService } from '../db/db.service.js';
import { IdentityService } from '../identity/identity.service.js';
import { CommunityAuth, type CommunityOperatorCredentials, type Session } from './auth.js';
import { CommunityMedia } from './media.js';
import {
  canManageSpace,
  canReadRoom,
  getPackage,
  getRoom,
  getSpace,
  getVisibleMessages,
  hasRootSpaceAccess,
  hasScope,
  manageRoom,
  packagesActive,
  readRoom,
  selectRooms,
  visibleMessages,
  withinSpace,
  type Message,
  type Room,
  type Scope,
  type Space,
} from './resources.js';
import { change, forbidden, iso, missing, one, rows, type Queryable } from './store.js';
import { visibleAnchor } from './timeline.js';
import { messageInteractions } from './interactions.js';

const PAGE = 30;
type Page = { cursor?: string; limit?: number };
type MessagePage = Page & { anchor?: string };
type Profile = { id: string; display_name: string; role?: string; has_avatar: boolean };
type Personal = {
  pinned: boolean;
  muted: boolean;
  archived: boolean;
  hidden: boolean;
  read_through: string;
  manually_unread: boolean;
};
type Attachment = { id: string; name: string; kind: string; content_type: string; size: number };
type TimelineRow = Message & { visible_reply_id: string | null; author_name: string | null };
type AuditRow = {
  seq: string;
  actor_id: string;
  actor_name: string;
  package_id: string;
  space_id: string | null;
  room_id: string | null;
  operation_id: string | null;
  action: string;
  title: string;
  created_at: Date;
};

const visibleRooms = sql`r.matrix_id IS NOT NULL AND r.state IN ('active', 'archived')
  AND NOT r.encrypted AND (r.space_id IS NULL OR sm.state = 'active')`;

function currentRoomMembers() {
  return sql`member.room_id = r.id AND member.state = 'active'
    AND (r.space_id IS NULL OR EXISTS (
      SELECT 1 FROM community_space_members space_member
      WHERE space_member.space_id = r.space_id AND space_member.account_id = member.account_id
        AND space_member.state = 'active'))`;
}

function sharedMemberships(actor: string) {
  return sql`WITH readable_rooms AS (
    ${selectRooms(actor)} WHERE ${visibleRooms} AND m.state = 'active'
      AND NOT EXISTS (SELECT 1 FROM community_personal_views v
        WHERE v.room_id = r.id AND v.account_id = ${actor} AND v.hidden)
  ), shared_memberships AS (
    SELECT r.id AS room_id, member.account_id
    FROM readable_rooms r JOIN community_room_members member ON ${currentRoomMembers()}
    WHERE member.account_id <> ${actor}
  )`;
}

function profileView(row: Profile) {
  return { id: row.id, displayName: row.display_name, hasAvatar: row.has_avatar };
}

@Injectable()
export class CommunityRead {
  constructor(
    private readonly database: DbService,
    private readonly auth: CommunityAuth,
    private readonly identity: IdentityService,
    private readonly media: CommunityMedia,
  ) {}

  private read<T>(token: string | undefined, run: (tx: Queryable, session: Session) => Promise<T>) {
    return this.database.db.transaction(async (tx) => run(tx, await this.auth.session(tx, token)), {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
  }

  private cursor(scope: string, account: string, position: string) {
    const mac = createHmac('sha256', this.identity.privateKeyJwk.d)
      .update(JSON.stringify(['community-cursor/1', scope, account, position]))
      .digest('base64url');
    return `${position}.${mac}`;
  }

  private position(scope: string, account: string, cursor?: string) {
    if (!cursor) return undefined;
    const part = /^([a-f0-9-]{1,36})\.[A-Za-z0-9_-]{43}$/.exec(cursor)?.[1];
    if (
      !part ||
      !constantTimeEqual(Buffer.from(cursor), Buffer.from(this.cursor(scope, account, part)))
    ) {
      throw new DshError('IM_INVALID_INPUT', 'cursor does not belong to this query');
    }
    return part;
  }

  private page<T, O>(
    list: T[],
    page: Page,
    actor: string,
    scope: string,
    key: (row: T) => string,
    convert: (row: T) => O,
  ) {
    const limit = page.limit ?? PAGE;
    const items = list.slice(0, limit);
    return {
      items: items.map(convert),
      next: list.length > limit ? this.cursor(scope, actor, key(items.at(-1)!)) : undefined,
    };
  }

  async snapshot(
    token: string | undefined,
    { operatorDigest, rootCredential }: CommunityOperatorCredentials,
  ) {
    return this.read(token, async (tx, session) => {
      const actor = session.account_id;
      const profile = await one<Profile>(
        tx,
        sql`SELECT id, display_name, avatar_png IS NOT NULL AS has_avatar FROM community_accounts WHERE id = ${actor}`,
      );
      let operatorValid = false;
      if (operatorDigest) {
        try {
          await this.auth.operator(tx, session, operatorDigest);
          operatorValid = true;
        } catch (error) {
          if (!(error instanceof DshError)) throw error;
        }
      }
      const packages = await this.listPackages(tx, actor, {});
      const rootOperator = operatorValid && (await this.auth.rootOperator(tx, rootCredential));
      const communities = await this.listSpaces(tx, actor, {}, operatorValid, rootOperator);
      const rooms = await this.listRooms(tx, actor, {}, operatorValid);
      return {
        version: COMMUNITY_VERSION,
        account: {
          id: actor,
          displayName: profile?.display_name,
          hasAvatar: profile?.has_avatar ?? false,
        },
        sessionId: session.id,
        operatorValid,
        features: {
          devices: true,
          invitations: true,
          text: true,
          media: this.media.enabled,
          personalViews: true,
          interactions: true,
          memberDirectory: true,
          anchoredHistory: true,
          governance: true,
        },
        packages,
        communities,
        rooms,
      };
    });
  }

  async profile(token: string | undefined, displayName: string) {
    return change(this.database.db, async (tx) => {
      const session = await this.auth.session(tx, token);
      await tx.execute(
        sql`UPDATE community_accounts SET display_name = ${displayName} WHERE id = ${session.account_id}`,
      );
      return { id: session.account_id, displayName };
    });
  }

  async profileAvatar(token: string | undefined, value: string | null) {
    return change(this.database.db, async (tx) => {
      const session = await this.auth.session(tx, token);
      const png = value === null ? null : Buffer.from(value, 'base64');
      if (png) {
        const type = await fileTypeFromBuffer(png).catch(() => undefined);
        if (
          png.length < 45 ||
          png.length > 72 * 1024 ||
          type?.mime !== 'image/png' ||
          png.readUInt32BE(16) !== 128 ||
          png.readUInt32BE(20) !== 128 ||
          png.toString('ascii', png.length - 8, png.length - 4) !== 'IEND' ||
          png.toString('base64') !== value
        ) {
          throw new DshError('IM_MEDIA_TYPE_UNSUPPORTED', 'A 128 × 128 PNG portrait is required');
        }
      }
      await tx.execute(
        sql`UPDATE community_accounts SET avatar_png = ${png} WHERE id = ${session.account_id}`,
      );
      return { ok: true };
    });
  }

  async avatar(accountId: string): Promise<Buffer> {
    const profile = await one<{ avatar_png: Buffer | Uint8Array }>(
      this.database.db,
      sql`SELECT avatar_png FROM community_accounts WHERE id = ${accountId} AND avatar_png IS NOT NULL`,
    );
    if (!profile) throw missing();
    return Buffer.from(profile.avatar_png);
  }

  async packages(page: Page, token?: string) {
    return this.read(token, (tx, session) => this.listPackages(tx, session.account_id, page));
  }

  private async listPackages(tx: Queryable, actor: string, page: Page) {
    const scope = 'packages';
    const pos = this.position(scope, actor, page.cursor);
    const result = await rows<{
      id: string;
      owner: boolean;
      scopes: Scope[] | null;
      title: string;
      state: string;
      version: number;
    }>(
      tx,
      sql`
      SELECT p.id, p.owner_id = ${actor} AS owner, d.scopes, p.title, p.state, p.version
      FROM community_packages p LEFT JOIN community_delegations d
        ON d.package_id = p.id AND d.account_id = ${actor} AND d.expires_at > now()
      WHERE (p.owner_id = ${actor} OR d.account_id IS NOT NULL)
        ${pos ? sql`AND p.id > ${pos}` : sql``}
      ORDER BY p.id LIMIT ${(page.limit ?? PAGE) + 1}
    `,
    );
    return this.page(
      result,
      page,
      actor,
      scope,
      (row) => row.id,
      (row) => ({
        id: row.id,
        owner: row.owner,
        title: row.title,
        state: row.state,
        version: row.version,
        scopes: row.owner ? ['create', 'communities', 'rooms'] : (row.scopes ?? []),
        canCreate: row.state === 'active' && (row.owner || !!row.scopes?.includes('create')),
      }),
    );
  }

  async spaces(
    page: Page,
    token: string | undefined,
    { operatorDigest, rootCredential }: CommunityOperatorCredentials,
  ) {
    return this.read(token, async (tx, session) => {
      if (operatorDigest) await this.auth.operator(tx, session, operatorDigest);
      const rootOperator = !!operatorDigest && (await this.auth.rootOperator(tx, rootCredential));
      return this.listSpaces(tx, session.account_id, page, !!operatorDigest, rootOperator);
    });
  }

  private async listSpaces(
    tx: Queryable,
    actor: string,
    page: Page,
    operator: boolean,
    rootOperator: boolean,
  ) {
    const scope = 'communities';
    const pos = this.position(scope, actor, page.cursor);
    const result = await rows<Space & { member_count: string }>(
      tx,
      sql`SELECT s.*, p.state AS package_state, m.role, m.state AS member_state, m.node_operator_granted_at,
        (SELECT count(*) FROM community_space_members member
          WHERE member.space_id = s.id AND member.state = 'active') AS member_count
      FROM community_space_members m JOIN community_spaces s ON s.id = m.space_id
      JOIN community_packages p ON p.id = s.package_id
      WHERE m.account_id = ${actor} AND m.state = 'active' ${pos ? sql`AND s.id > ${pos}` : sql``}
      ORDER BY s.id LIMIT ${(page.limit ?? PAGE) + 1}`,
    );
    const resultPage = this.page(
      result,
      page,
      actor,
      scope,
      (row) => row.id,
      (row) => row,
    );
    const items = await Promise.all(
      resultPage.items.map(async (row) => {
        const canManageByRole = operator && (await canManageSpace(tx, row, actor));
        const canManageByRoot = hasRootSpaceAccess(row, rootOperator);
        return {
          id: row.id,
          packageId: row.package_id,
          title: row.title,
          slug: row.slug,
          color: row.color,
          description: row.description,
          role: row.role,
          version: row.version,
          listed: row.listed,
          joinPolicy: row.join_policy,
          packageState: row.package_state,
          memberCount: Number(row.member_count),
          canManage: canManageByRole || canManageByRoot,
          ...(canManageByRoot ? { canManageRooms: canManageByRole } : {}),
        };
      }),
    );
    return { items, next: resultPage.next };
  }

  async rooms(page: Page, token?: string, operatorDigest?: string) {
    return this.read(token, async (tx, session) => {
      if (operatorDigest) await this.auth.operator(tx, session, operatorDigest);
      return this.listRooms(tx, session.account_id, page, !!operatorDigest);
    });
  }

  private async listRooms(tx: Queryable, actor: string, page: Page, operator: boolean) {
    const scope = 'rooms';
    const pos = this.position(scope, actor, page.cursor);
    const result = await rows<Room>(
      tx,
      sql`${selectRooms(actor)}
      WHERE ${visibleRooms}
        AND (m.state = 'active' OR (r.state = 'active' AND r.public_join
          AND p.state = 'active' AND coalesce(sp.state, 'active') = 'active'
          AND coalesce(m.state, 'left') <> 'banned'))
        ${pos ? sql`AND r.position > ${pos}::bigint` : sql``}
      ORDER BY r.position LIMIT ${(page.limit ?? PAGE) + 1}`,
    );
    const resultPage = this.page(
      result,
      page,
      actor,
      scope,
      (row) => String(row.position),
      (row) => row,
    );
    return {
      items: await Promise.all(
        resultPage.items.map((room) => this.roomSummary(tx, actor, room, operator)),
      ),
      next: resultPage.next,
    };
  }

  async room(id: string, token?: string, operatorDigest?: string) {
    return this.read(token, async (tx, session) => {
      const actor = session.account_id;
      if (operatorDigest) await this.auth.operator(tx, session, operatorDigest);
      const room = await getRoom(tx, id, actor);
      if (!canReadRoom(room) && !this.joinable(room)) throw missing();
      return this.roomSummary(tx, actor, room, !!operatorDigest);
    });
  }

  private joinable(room: Room) {
    return (
      room.state === 'active' &&
      !!room.matrix_id &&
      !room.encrypted &&
      room.public_join &&
      room.member_state !== 'banned' &&
      withinSpace(room) &&
      packagesActive(room)
    );
  }

  private async roomSummary(tx: Queryable, actor: string, room: Room, operator: boolean) {
    const base = {
      id: room.id,
      title: room.title,
      kind: room.kind,
      communityId: room.space_id,
      joined: canReadRoom(room),
      canJoin:
        this.joinable(room) && room.member_state !== 'active' && room.member_state !== 'pending',
    };
    if (!base.joined) return base;
    const personal = await one<Personal>(
      tx,
      sql`SELECT * FROM community_personal_views
      WHERE account_id = ${actor} AND room_id = ${room.id}`,
    );
    const text = await this.messagePage(tx, room, actor, { limit: 1 }, undefined, false);
    const count = await one<{ count: string }>(
      tx,
      sql`SELECT count(*) AS count FROM community_messages m
      WHERE ${visibleMessages(room, actor)} AND m.seq > ${personal?.read_through ?? '0'}::bigint AND m.author_id <> ${actor}`,
    );
    const memberCount = await one<{ count: string }>(
      tx,
      sql`SELECT count(*) AS count FROM community_rooms r
      JOIN community_room_members member ON ${currentRoomMembers()} WHERE r.id = ${room.id}`,
    );
    const pinned =
      room.pinned_id &&
      (await one(tx, sql`SELECT 1 WHERE ${visibleAnchor(room, actor, room.pinned_id)}`));
    const manage =
      operator && room.role !== 'member' && (await hasScope(tx, room.package_id, actor, 'rooms'));
    return {
      ...base,
      description: room.description,
      color: room.color,
      packageId: room.package_id,
      state: room.state,
      role: room.role,
      version: room.version,
      ...(room.kind === 'channel'
        ? { avatarVersion: room.avatar_version, hasAvatar: room.has_avatar }
        : {}),
      slowSeconds: room.slow_seconds,
      pinnedMessageId: pinned ? room.pinned_id : null,
      unreadCount: Number(count?.count ?? 0),
      memberCount: Number(memberCount?.count ?? 0),
      latestMessage: text.items[0],
      personal: {
        pinned: !!personal?.pinned,
        muted: !!personal?.muted,
        archived: !!personal?.archived,
        hidden: !!personal?.hidden,
        manuallyUnread: !!personal?.manually_unread,
      },
      allowedActions: {
        send: room.state === 'active' && room.kind === 'group' && packagesActive(room),
        announce:
          manage && room.state === 'active' && room.kind === 'channel' && packagesActive(room),
        manage,
        role: manage && room.role === 'owner',
        leave: room.role !== 'owner',
      },
    };
  }

  async messages(roomId: string, page: MessagePage, query?: string, token?: string) {
    return this.read(token, async (tx, session) => {
      const actor = session.account_id;
      const room = await getRoom(tx, roomId, actor);
      readRoom(room);
      return this.messagePage(tx, room, actor, page, query);
    });
  }

  async selectedMessages(roomId: string, ids: string[], token?: string) {
    return this.read(token, async (tx, session) => {
      const room = await getRoom(tx, roomId, session.account_id);
      readRoom(room);
      const messages = await getVisibleMessages(tx, room, session.account_id, ids);
      return Promise.all(
        messages.map(async ({ id, text }) => ({
          id,
          text,
          attachments: await this.messageAttachments(tx, room.id, id),
        })),
      );
    });
  }

  private async messageAttachments(tx: Queryable, roomId: string, messageId: string) {
    const attachments = await rows<Attachment>(
      tx,
      sql`SELECT u.id, u.name, u.kind, u.content_type, u.size
        FROM community_message_media mm JOIN community_uploads u ON u.id = mm.upload_id
        WHERE mm.message_id = ${messageId} ORDER BY u.id`,
    );
    return attachments.map((item) => ({
      id: item.id,
      name: item.name,
      kind: item.kind,
      contentType: item.content_type,
      size: item.size,
      path: `/v1/community/rooms/${roomId}/media/${item.id}`,
    }));
  }

  private async messagePage(
    tx: Queryable,
    room: Room,
    actor: string,
    page: MessagePage,
    query?: string,
    includeInteractions = true,
  ) {
    const scope = JSON.stringify(
      page.anchor ? ['messages', room.id, query, page.anchor] : ['messages', room.id, query],
    );
    const pos = this.position(scope, actor, page.cursor);
    const anchor = page.anchor
      ? (await getVisibleMessages(tx, room, actor, [page.anchor]))[0]!.seq
      : undefined;
    const result = await rows<TimelineRow>(
      tx,
      sql`
      SELECT m.*, (SELECT a.display_name FROM community_accounts a WHERE a.id = m.author_id)
        AS author_name, CASE WHEN m.reply_to_id IN (
        SELECT m.id FROM community_messages m WHERE ${visibleMessages(room, actor)}
      ) THEN m.reply_to_id ELSE NULL END AS visible_reply_id
      FROM community_messages m WHERE ${visibleMessages(room, actor)}
        ${pos ? sql`AND m.seq < ${pos}::bigint` : sql``}
        ${anchor ? sql`AND m.seq <= ${anchor}::bigint` : sql``}
        ${
          query
            ? sql`AND (strpos(lower(m.text), lower(${query})) > 0 OR EXISTS (
          SELECT 1 FROM community_message_media mm JOIN community_uploads u ON u.id = mm.upload_id
          WHERE mm.message_id = m.id AND strpos(lower(u.name), lower(${query})) > 0))`
            : sql``
        }
      ORDER BY m.seq DESC LIMIT ${(page.limit ?? PAGE) + 1}`,
    );
    const resultPage = this.page(
      result,
      page,
      actor,
      scope,
      (row) => String(row.seq),
      (row) => row,
    );
    const { reactions, polls } = await messageInteractions(
      tx,
      room,
      actor,
      includeInteractions ? resultPage.items.map((row) => row.id) : [],
    );
    const items = await Promise.all(
      resultPage.items.map(async (row) => {
        return {
          id: row.id,
          text: row.text,
          authorId: row.announcement ? null : row.author_id,
          authorName: row.announcement ? null : row.author_name,
          announcement: row.announcement,
          forwarded: row.forwarded,
          replyToId: row.visible_reply_id,
          createdAt: iso(row.created_at),
          editedAt: row.edited_at ? iso(row.edited_at) : null,
          attachments: await this.messageAttachments(tx, room.id, row.id),
          ...(reactions.has(row.id) ? { reactions: reactions.get(row.id) } : {}),
          ...(polls.has(row.id) ? { poll: polls.get(row.id) } : {}),
        };
      }),
    );
    return { items, next: resultPage.next, version: room.version };
  }

  async memberDirectory(page: Page, query?: string, token?: string) {
    return this.read(token, async (tx, session) => {
      const actor = session.account_id;
      const scope = JSON.stringify(['member-directory', query]);
      const pos = this.position(scope, actor, page.cursor);
      const list = await rows<Profile>(
        tx,
        sql`${sharedMemberships(actor)}
        SELECT a.id, a.display_name, a.avatar_png IS NOT NULL AS has_avatar
        FROM community_accounts a
        WHERE EXISTS (SELECT 1 FROM shared_memberships WHERE account_id = a.id)
          ${pos ? sql`AND a.id > ${pos}` : sql``}
          ${query ? sql`AND strpos(lower(a.display_name), lower(${query})) > 0` : sql``}
        ORDER BY a.id LIMIT ${(page.limit ?? PAGE) + 1}`,
      );
      return this.page(list, page, actor, scope, (row) => row.id, profileView);
    });
  }

  async memberProfile(memberId: string, page: Page, token?: string) {
    return this.read(token, async (tx, session) => {
      const actor = session.account_id;
      const person = await one<Profile>(
        tx,
        sql`${sharedMemberships(actor)}
        SELECT a.id, a.display_name, a.avatar_png IS NOT NULL AS has_avatar
        FROM community_accounts a WHERE a.id = ${memberId} AND a.id <> ${actor} AND (
          EXISTS (SELECT 1 FROM shared_memberships WHERE account_id = a.id) OR EXISTS (
            SELECT 1 FROM community_space_members viewer JOIN community_space_members member
              ON member.space_id = viewer.space_id AND member.account_id = a.id
                AND member.state = 'active'
            WHERE viewer.account_id = ${actor} AND viewer.state = 'active'))`,
      );
      if (!person) throw missing();
      const scope = `member-profile:${memberId}`;
      const pos = this.position(scope, actor, page.cursor);
      const list = await rows<{ room_id: string }>(
        tx,
        sql`${sharedMemberships(actor)}
        SELECT room_id FROM shared_memberships WHERE account_id = ${memberId}
          ${pos ? sql`AND room_id > ${pos}` : sql``}
        ORDER BY room_id LIMIT ${(page.limit ?? PAGE) + 1}`,
      );
      const rooms = this.page(
        list,
        page,
        actor,
        scope,
        (row) => row.room_id,
        (row) => row.room_id,
      );
      return { member: profileView(person), ...rooms };
    });
  }

  async members(target: { roomId: string } | { spaceId: string }, page: Page, token?: string) {
    return this.read(token, async (tx, session) => {
      const actor = session.account_id;
      let condition;
      let scope;
      if ('roomId' in target) {
        const room = await getRoom(tx, target.roomId, actor);
        readRoom(room);
        scope = `members:room:${room.id}`;
        condition = sql`community_room_members m WHERE m.room_id = ${room.id}
          AND (${room.space_id}::uuid IS NULL OR EXISTS (
            SELECT 1 FROM community_space_members sm WHERE sm.space_id = ${room.space_id}
              AND sm.account_id = m.account_id AND sm.state = 'active'))`;
      } else {
        const space = await getSpace(tx, target.spaceId, actor);
        if (space.member_state !== 'active') throw missing();
        scope = `members:space:${space.id}`;
        condition = sql`community_space_members m WHERE m.space_id = ${space.id}`;
      }
      const pos = this.position(scope, actor, page.cursor);
      const list = await rows<Profile>(
        tx,
        sql`SELECT a.id, a.display_name, m.role, a.avatar_png IS NOT NULL AS has_avatar
        FROM community_accounts a, ${condition} AND m.account_id = a.id AND m.state = 'active'
        ${pos ? sql`AND a.id > ${pos}` : sql``}
        ORDER BY a.id LIMIT ${(page.limit ?? PAGE) + 1}`,
      );
      return this.page(
        list,
        page,
        actor,
        scope,
        (row) => row.id,
        (row) => ({ ...profileView(row), role: row.role }),
      );
    });
  }

  async audit(
    target: { packageId: string } | { roomId: string },
    page: Page,
    token?: string,
    operatorDigest?: string,
  ) {
    return this.read(token, async (tx, session) => {
      await this.auth.operator(tx, session, operatorDigest);
      const actor = session.account_id;
      let condition;
      let scope;
      if ('packageId' in target) {
        const pack = await getPackage(tx, target.packageId);
        if (pack.owner_id !== actor) throw forbidden();
        scope = `audit:package:${pack.id}`;
        condition = sql`package_id = ${pack.id}`;
      } else {
        const room = await getRoom(tx, target.roomId, actor);
        await manageRoom(tx, room, actor);
        scope = `audit:room:${room.id}`;
        condition = sql`room_id = ${room.id}`;
      }
      const pos = this.position(scope, actor, page.cursor);
      const list = await rows<AuditRow>(
        tx,
        sql`SELECT community_audit.*,
          (SELECT a.display_name FROM community_accounts a WHERE a.id = actor_id) AS actor_name
          FROM community_audit
        WHERE ${condition} ${pos ? sql`AND seq < ${pos}::bigint` : sql``}
        ORDER BY seq DESC LIMIT ${(page.limit ?? PAGE) + 1}`,
      );
      return this.page(
        list,
        page,
        actor,
        scope,
        (row) => String(row.seq),
        (row) => ({
          actorId: row.actor_id,
          actorName: row.actor_name,
          operationId: row.operation_id,
          packageId: row.package_id,
          communityId: row.space_id,
          roomId: row.room_id,
          action: row.action,
          title: row.title,
          createdAt: iso(row.created_at),
        }),
      );
    });
  }
}
