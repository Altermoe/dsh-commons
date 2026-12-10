import { DshError } from '@dsh-commons/protocol';
import {
  communityAdminGrantSchema,
  communityAdminSearchSchema,
  communityAdminSpacesPath,
  communityIdSchema,
  type CommunityAdminMember,
  type CommunityAdminMembers,
  type CommunityAdminSpaces,
} from '@dsh-commons/protocol/community';
import {
  Body,
  Controller,
  Get,
  Header,
  Logger,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AdminTokenGuard } from '../common/admin-token.guard.js';
import { DbService } from '../db/db.service.js';
import { canManageSpace, type PackageState } from './resources.js';
import { change, one, rows, type Queryable } from './store.js';

const pageSize = 30;
type Member = Omit<CommunityAdminMember, 'canManage'> & {
  member_state: 'active';
  node_operator_granted_at: Date | null;
};

const selectMember = sql`a.id, a.display_name AS "displayName", m.role, m.state AS member_state,
  m.node_operator_granted_at
  FROM community_space_members m JOIN community_accounts a ON a.id = m.account_id`;

function parseAdminInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new DshError(
      'IM_INVALID_INPUT',
      'The community operator request is invalid. Reopen Node management and select the community and member again.',
    );
  }
  return parsed.data;
}

function page<T extends { id: string }>(result: T[]) {
  const items = result.slice(0, pageSize);
  return { items, next: result.length > pageSize ? items.at(-1)?.id : undefined };
}

async function activeSpace(tx: Queryable, communityId: string) {
  const space = await one<{ package_id: string; owner_id: string; state: PackageState }>(
    tx,
    sql`SELECT p.id AS package_id, p.owner_id, p.state
      FROM community_spaces s JOIN community_packages p ON p.id = s.package_id
      WHERE s.id = ${communityId}`,
  );
  if (!space) {
    throw new DshError(
      'IM_NOT_FOUND',
      'The community is unavailable on this node. Refresh the community list and select a community again.',
    );
  }
  if (space.state !== 'active') {
    throw new DshError(
      'IM_CONFLICT',
      'The community’s service package is inactive. Ask the service package owner to check its status before granting permissions.',
    );
  }
  return space;
}

@Controller(communityAdminSpacesPath)
@UseGuards(AdminTokenGuard)
export class CommunityOperatorGrantsController {
  private readonly logger = new Logger(CommunityOperatorGrantsController.name);

  constructor(private readonly database: DbService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async communities(@Query() query: unknown): Promise<CommunityAdminSpaces> {
    const { q, cursor } = parseAdminInput(communityAdminSearchSchema, query);
    const result = await rows<CommunityAdminSpaces['items'][number]>(
      this.database.db,
      sql`SELECT s.id, s.title
        FROM community_spaces s JOIN community_packages p ON p.id = s.package_id
        WHERE p.state = 'active'
        ${q ? sql`AND strpos(lower(s.title), lower(${q})) > 0` : sql``}
        ${cursor ? sql`AND s.id > ${cursor}` : sql``}
        ORDER BY s.id LIMIT ${pageSize + 1}`,
    );
    return page(result);
  }

  @Get(':id/members')
  @Header('Cache-Control', 'no-store')
  async members(@Param('id') id: string, @Query() query: unknown): Promise<CommunityAdminMembers> {
    const communityId = parseAdminInput(communityIdSchema, id);
    const { q, cursor } = parseAdminInput(communityAdminSearchSchema, query);
    return this.database.db.transaction(
      async (tx) => {
        const space = await activeSpace(tx, communityId);
        const result = page(
          await rows<Member>(
            tx,
            sql`SELECT ${selectMember}
              WHERE m.space_id = ${communityId} AND m.state = 'active'
              ${q ? sql`AND strpos(lower(a.display_name), lower(${q})) > 0` : sql``}
              ${cursor ? sql`AND a.id > ${cursor}` : sql``}
              ORDER BY a.id LIMIT ${pageSize + 1}`,
          ),
        );
        const items = await Promise.all(
          result.items.map(async (member) => ({
            id: member.id,
            displayName: member.displayName,
            role: member.role,
            canManage: await canManageSpace(
              tx,
              { ...member, package_id: space.package_id },
              member.id,
              space.owner_id,
            ),
          })),
        );
        return { items, next: result.next };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  @Put(':id/operators')
  @Header('Cache-Control', 'no-store')
  async grant(@Param('id') id: string, @Body() body: unknown): Promise<CommunityAdminMember> {
    const communityId = parseAdminInput(communityIdSchema, id);
    const { accountId } = parseAdminInput(communityAdminGrantSchema, body);
    const { member, changed } = await change(this.database.db, async (tx) => {
      const space = await activeSpace(tx, communityId);
      const row = await one<Member>(
        tx,
        sql`SELECT ${selectMember}
          WHERE m.space_id = ${communityId} AND m.account_id = ${accountId} AND m.state = 'active'`,
      );
      if (!row) {
        throw new DshError(
          'IM_NOT_FOUND',
          'This account is no longer an active member. Refresh the member list and select a current member.',
        );
      }
      const role = row.role === 'member' && accountId !== space.owner_id ? 'admin' : row.role;
      const changed = accountId !== space.owner_id && row.node_operator_granted_at === null;
      if (changed) {
        await tx.execute(sql`UPDATE community_space_members SET role = ${role}, node_operator_granted_at = now()
          WHERE space_id = ${communityId} AND account_id = ${accountId}`);
      }
      return {
        member: { id: row.id, displayName: row.displayName, role, canManage: true },
        changed,
      };
    });
    if (changed) this.logger.log({ action: 'community.operator.granted', communityId, accountId });
    return member;
  }
}
