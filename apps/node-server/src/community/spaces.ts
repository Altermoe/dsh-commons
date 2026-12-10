import { DshError, signCanonical } from '@dsh-commons/protocol';
import {
  COMMUNITY_VERSION,
  type CommunityCard,
  type CommunityCommand,
} from '@dsh-commons/protocol/community';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { APP_CONFIG } from '../common/tokens.js';
import type { AppConfig } from '../config/env.js';
import { DbService } from '../db/db.service.js';
import { IdentityService } from '../identity/identity.service.js';
import { CommunityAuth, type CommunityOperatorCredentials } from './auth.js';
import {
  active,
  audit,
  checkVersion,
  forPackage,
  forSpace,
  getPackage,
  getSpace,
  hasScope,
  manageSpace,
  revokeRoomMembers,
  type Package,
  type Space,
} from './resources.js';
import {
  change,
  conflict,
  forbidden,
  future,
  id,
  iso,
  missing,
  one,
  rows,
  time,
  type Queryable,
} from './store.js';

type SpaceCommand = Extract<
  CommunityCommand,
  { action: `im.community.${string}` | 'im.discovery.join' }
>;
type PackageCommand = Extract<CommunityCommand, { action: `im.package.${string}` }>;
type Invite = {
  id: string;
  space_id: string;
  expires_at: Date;
  max_uses: number;
  used: number;
  revoked_at: Date | null;
};

export async function bootstrapPackage(tx: Queryable, key: string, title: string, ownerId: string) {
  const existing = await one<Package>(
    tx,
    sql`SELECT * FROM community_packages WHERE bootstrap_key = ${key}`,
  );
  if (existing) {
    if (existing.owner_id !== ownerId)
      throw conflict('bootstrap key already belongs to another account');
    return existing.id;
  }
  await assertAccount(tx, ownerId);
  const packageId = id();
  await tx.execute(sql`INSERT INTO community_packages (id, bootstrap_key, owner_id, title)
    VALUES (${packageId}, ${key}, ${ownerId}, ${title})`);
  await audit(tx, ownerId, 'im.package.bootstrap', { package_id: packageId, title }, null);
  return packageId;
}

export async function assertAccount(tx: Queryable, accountId: string) {
  if (!(await one(tx, sql`SELECT 1 FROM community_accounts WHERE id = ${accountId}`)))
    throw missing();
}

export async function authorizePackage(tx: Queryable, actor: string, command: PackageCommand) {
  const pack = await getPackage(tx, command.packageId);
  if (pack.owner_id !== actor) throw forbidden();
  return pack;
}

export async function applyPackage(
  tx: Queryable,
  actor: string,
  command: PackageCommand,
  operationId: string,
) {
  const pack = await authorizePackage(tx, actor, command);
  switch (command.action) {
    case 'im.package.delegate':
      active(pack.state);
      await assertAccount(tx, command.userId);
      if (pack.owner_id === command.userId)
        throw conflict('the owner has inherent package permissions');
      assertFuture(command.expiresAt, 365);
      await tx.execute(sql`
        INSERT INTO community_delegations (package_id, account_id, scopes, expires_at)
        VALUES (${pack.id}, ${command.userId}, ${sql.param([...new Set(command.scopes)])}::text[], ${command.expiresAt})
        ON CONFLICT (package_id, account_id) DO UPDATE SET scopes = EXCLUDED.scopes, expires_at = EXCLUDED.expires_at
      `);
      break;
    case 'im.package.revoke':
      await tx.execute(
        sql`DELETE FROM community_delegations WHERE package_id = ${pack.id} AND account_id = ${command.userId}`,
      );
      break;
    case 'im.package.transfer':
      checkVersion(pack.version, command.expectedVersion);
      if (pack.state === 'retired' || pack.owner_id === command.userId)
        throw conflict('package ownership cannot be transferred');
      await assertAccount(tx, command.userId);
      await tx.execute(
        sql`UPDATE community_packages SET owner_id = ${command.userId}, version = version + 1 WHERE id = ${pack.id}`,
      );
      await tx.execute(sql`DELETE FROM community_delegations WHERE package_id = ${pack.id}
        AND account_id IN (${actor}, ${command.userId})`);
      break;
    case 'im.package.state': {
      checkVersion(pack.version, command.expectedVersion);
      if (pack.state === 'retired') throw conflict('retired package IDs are reserved');
      if (command.state === 'retired') {
        if (pack.state !== 'paused') throw conflict('pause the package before retirement');
        if (
          await one(
            tx,
            sql`SELECT 1 FROM community_rooms r JOIN community_spaces s ON s.id = r.space_id
          WHERE s.package_id = ${pack.id} AND r.package_id <> ${pack.id} AND r.state <> 'deleted'`,
          )
        ) {
          throw conflict('move externally owned rooms before retirement');
        }
        if (
          await one(
            tx,
            sql`SELECT 1 FROM community_operations o JOIN community_rooms r ON r.id = o.queue_key
          JOIN community_packages p ON p.id = r.package_id WHERE p.id = ${pack.id} AND o.state = 'pending'`,
          )
        ) {
          throw conflict('wait for the package outbox to finish before retirement');
        }
        await tx.execute(sql`UPDATE community_invites i SET revoked_at = COALESCE(i.revoked_at, now())
          FROM community_spaces s WHERE i.space_id = s.id AND s.package_id = ${pack.id}`);
        await tx.execute(sql`DELETE FROM community_delegations WHERE package_id = ${pack.id}`);
      }
      await tx.execute(
        sql`UPDATE community_packages SET state = ${command.state}, version = version + 1 WHERE id = ${pack.id}`,
      );
      break;
    }
  }
  await audit(tx, actor, command.action, forPackage(pack), operationId);
  return pack.id;
}

export function spaceIsPersonal(command: SpaceCommand) {
  return (
    command.action === 'im.community.join' ||
    command.action === 'im.discovery.join' ||
    command.action === 'im.community.leave'
  );
}

export async function authorizeSpace(
  tx: Queryable,
  actor: string,
  command: SpaceCommand,
  rootOperator = false,
) {
  if (command.action === 'im.community.create') {
    if (!(await hasScope(tx, command.packageId, actor, 'create'))) throw forbidden();
    return getPackage(tx, command.packageId);
  }
  const space = await getSpace(tx, command.communityId, actor);
  if (!spaceIsPersonal(command)) await manageSpace(tx, space, actor, rootOperator);
  if (space.member_state === 'banned' && spaceIsPersonal(command)) throw missing();
  return space;
}

export async function applySpace(
  tx: Queryable,
  actor: string,
  command: SpaceCommand,
  operationId: string,
  rootOperator: boolean,
) {
  if (command.action === 'im.community.create') {
    const pack = await getPackage(tx, command.packageId);
    if (!(await hasScope(tx, pack.id, actor, 'create'))) throw forbidden();
    active(pack.state);
    if (await one(tx, sql`SELECT 1 FROM community_spaces WHERE slug = ${command.slug}`)) {
      throw conflict('community slug is reserved');
    }
    const spaceId = id();
    await tx.execute(sql`INSERT INTO community_spaces (id, package_id, slug, title, description, color)
      VALUES (${spaceId}, ${pack.id}, ${command.slug}, ${command.title}, ${command.description}, ${command.color})`);
    await tx.execute(sql`INSERT INTO community_space_members (space_id, account_id, role, state)
      VALUES (${spaceId}, ${actor}, 'owner', 'active')`);
    await audit(
      tx,
      actor,
      command.action,
      { package_id: pack.id, space_id: spaceId, title: command.title },
      operationId,
    );
    return spaceId;
  }
  const space = await getSpace(tx, command.communityId, actor);
  if (command.action === 'im.community.join' || command.action === 'im.discovery.join') {
    return joinSpace(tx, space, actor, command.inviteDigest);
  }
  if (command.action === 'im.community.leave') {
    if (space.member_state === 'banned') throw missing();
    await removeSpaceMember(tx, space, actor, 'left');
    return space.id;
  }
  await manageSpace(tx, space, actor, rootOperator);
  let resultId = space.id;
  switch (command.action) {
    case 'im.community.policy':
      active(space.package_state);
      checkVersion(space.version, command.expectedVersion);
      await tx.execute(sql`UPDATE community_spaces SET listed = ${command.listed}, join_policy = ${command.joinPolicy},
        version = version + 1 WHERE id = ${space.id}`);
      break;
    case 'im.community.invite':
      active(space.package_state);
      assertFuture(command.expiresAt, 365);
      resultId = id();
      if (
        !(await one(
          tx,
          sql`INSERT INTO community_invites (id, space_id, digest, expires_at, max_uses)
        VALUES (${resultId}, ${space.id}, ${command.digest}, ${command.expiresAt}, ${command.maxUses})
        ON CONFLICT (digest) DO NOTHING RETURNING id`,
        ))
      )
        throw conflict('invite digest is already in use');
      break;
    case 'im.community.revoke-invite':
      if (
        !(await one(
          tx,
          sql`UPDATE community_invites SET revoked_at = COALESCE(revoked_at, now())
        WHERE id = ${command.inviteId} AND space_id = ${space.id} RETURNING id`,
        ))
      )
        throw missing();
      resultId = command.inviteId;
      break;
    case 'im.community.ban':
    case 'im.community.remove': {
      const target = await getSpace(tx, space.id, command.userId);
      if (target.role === 'owner' || target.role === 'admin' || command.userId === actor)
        throw forbidden();
      if (command.action === 'im.community.remove' && target.member_state !== 'active')
        throw missing();
      await assertAccount(tx, command.userId);
      await removeSpaceMember(
        tx,
        space,
        command.userId,
        command.action === 'im.community.ban' ? 'banned' : 'left',
      );
      break;
    }
    case 'im.community.role': {
      active(space.package_state);
      const pack = await getPackage(tx, space.package_id);
      if (space.role !== 'owner' && pack.owner_id !== actor) throw forbidden();
      if (
        !(await one(
          tx,
          sql`UPDATE community_space_members SET role = ${command.role},
            node_operator_granted_at = CASE WHEN ${command.role} = 'member' THEN NULL ELSE node_operator_granted_at END
        WHERE account_id = ${command.userId} AND space_id = ${space.id} AND state = 'active' AND role <> 'owner'
        RETURNING account_id`,
        ))
      )
        throw missing();
      break;
    }
  }
  await audit(tx, actor, command.action, forSpace(space), operationId);
  return resultId;
}

async function joinSpace(tx: Queryable, space: Space, actor: string, digest?: string) {
  if (space.member_state === 'banned') throw missing();
  if (space.member_state === 'active') return space.id;
  active(space.package_state);
  if (space.join_policy === 'invite') {
    if (!digest)
      throw new DshError('IM_INVITE_REQUIRED', 'community requires a current invitation');
    const record = await one<Invite>(
      tx,
      sql`SELECT * FROM community_invites
      WHERE space_id = ${space.id} AND digest = ${digest}`,
    );
    if (!record) throw invalidInvite();
    checkInvite(record);
    const invite = await one(
      tx,
      sql`UPDATE community_invites SET used = used + 1
      WHERE id = ${record.id} AND revoked_at IS NULL AND expires_at > clock_timestamp()
        AND used < max_uses RETURNING id`,
    );
    if (!invite) throw invalidInvite();
  }
  await tx.execute(sql`INSERT INTO community_space_members (space_id, account_id, role, state)
    VALUES (${space.id}, ${actor}, 'member', 'active')
    ON CONFLICT (space_id, account_id) DO UPDATE SET state = 'active'`);
  return space.id;
}

async function removeSpaceMember(
  tx: Queryable,
  space: Space,
  actor: string,
  state: 'left' | 'banned',
) {
  if (state === 'left' && space.member_state !== 'active') {
    const target = await getSpace(tx, space.id, actor);
    if (target.member_state !== 'active') return;
  }
  await tx.execute(sql`INSERT INTO community_space_members (space_id, account_id, role, state)
    VALUES (${space.id}, ${actor}, 'member', ${state})
    ON CONFLICT (space_id, account_id) DO UPDATE SET state = EXCLUDED.state, node_operator_granted_at = NULL,
      role = CASE WHEN community_space_members.role = 'owner' THEN 'owner' ELSE 'member' END`);
  await revokeRoomMembers(tx, sql`r.space_id = ${space.id} AND m.account_id = ${actor}`);
}

export function assertFuture(at: string, maxDays: number) {
  if (time(at) <= Date.now() || time(at) > future(maxDays * 86_400).getTime()) {
    throw new DshError('IM_INVALID_INPUT', 'expiration is outside the allowed period');
  }
}

const invalidInvite = () => new DshError('IM_INVITE_INVALID', 'invitation is unavailable');
const DIRECTORY_LIMIT = 30;

function checkInvite(invite: Invite) {
  if (invite.revoked_at) throw new DshError('IM_INVITE_REVOKED', 'invitation has been revoked');
  if (time(invite.expires_at) <= Date.now())
    throw new DshError('IM_INVITE_EXPIRED', 'invitation has expired');
  if (invite.used >= invite.max_uses)
    throw new DshError('IM_INVITE_EXHAUSTED', 'invitation has no remaining uses');
}

@Injectable()
export class CommunityDirectory {
  constructor(
    private readonly database: DbService,
    private readonly identity: IdentityService,
    private readonly auth: CommunityAuth,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private async signed(space: Space) {
    const card: CommunityCard = {
      version: COMMUNITY_VERSION,
      nodeId: this.identity.nodeId,
      communityId: space.id,
      origin: this.config.community!.origin,
      slug: space.slug,
      title: space.title,
      description: space.description,
      listed: space.listed,
      joinPolicy: space.join_policy,
      expiresAt: future(300).toISOString(),
    };
    return { card, signature: await signCanonical(card, this.identity.privateKeyJwk) };
  }

  async directory(after?: string) {
    const db = this.database.db;
    const page = await rows<Space>(
      db,
      sql`SELECT s.* FROM community_spaces s
      JOIN community_packages p ON p.id = s.package_id
      WHERE s.listed AND p.state = 'active' ${after ? sql`AND s.slug > ${after}` : sql``}
      ORDER BY s.slug LIMIT ${DIRECTORY_LIMIT + 1}`,
    );
    const items = page.slice(0, DIRECTORY_LIMIT);
    return {
      version: COMMUNITY_VERSION,
      entries: await Promise.all(items.map((space) => this.signed(space))),
      next: page.length > DIRECTORY_LIMIT ? items.at(-1)?.slug : undefined,
    };
  }

  async card(slug: string, token?: string) {
    const db = this.database.db;
    const site = await db.transaction(
      async (tx) => {
        const session = token ? await this.auth.session(tx, token) : undefined;
        const row = await one<{ id: string }>(
          tx,
          sql`SELECT id FROM community_spaces WHERE slug = ${slug}`,
        );
        if (!row) throw missing();
        const space = await getSpace(tx, row.id, session?.account_id);
        if (space.member_state === 'active') return space;
        if (
          space.package_state !== 'active' ||
          space.member_state === 'banned' ||
          (!space.listed && space.join_policy === 'invite')
        )
          throw missing();
        return space;
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    return this.signed(site);
  }

  async invite(digest: string, token?: string) {
    const site = await this.database.db.transaction(
      async (tx) => {
        const session = token ? await this.auth.session(tx, token) : undefined;
        const invite = await one<Invite>(
          tx,
          sql`SELECT * FROM community_invites WHERE digest = ${digest}`,
        );
        if (!invite) throw invalidInvite();
        const space = await getSpace(tx, invite.space_id, session?.account_id);
        if (space.member_state === 'active') return space;
        if (space.package_state !== 'active' || space.member_state === 'banned')
          throw invalidInvite();
        checkInvite(invite);
        return space;
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    return this.signed(site);
  }

  async invites(
    spaceId: string,
    sessionToken: string | undefined,
    credentials: CommunityOperatorCredentials,
    after?: string,
  ) {
    return this.database.db.transaction(
      async (tx) => {
        const session = await this.auth.session(tx, sessionToken);
        await this.auth.operator(tx, session, credentials.operatorDigest);
        const space = await getSpace(tx, spaceId, session.account_id);
        const rootOperator = await this.auth.rootOperator(tx, credentials.rootCredential);
        await manageSpace(tx, space, session.account_id, rootOperator);
        const page = await rows<Invite>(
          tx,
          sql`SELECT * FROM community_invites
        WHERE space_id = ${space.id} ${after ? sql`AND id > ${after}` : sql``}
        ORDER BY id LIMIT ${DIRECTORY_LIMIT + 1}`,
        );
        return {
          items: page.slice(0, DIRECTORY_LIMIT).map((invite) => ({
            id: invite.id,
            expiresAt: iso(invite.expires_at),
            remaining: invite.max_uses - invite.used,
            revokedAt: invite.revoked_at ? iso(invite.revoked_at) : null,
          })),
          next: page.length > DIRECTORY_LIMIT ? page[DIRECTORY_LIMIT - 1]?.id : undefined,
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async bootstrap(key: string, title: string, ownerId: string) {
    return change(this.database.db, (tx) => bootstrapPackage(tx, key, title, ownerId));
  }
}
