import { randomBytes } from 'node:crypto';
import { DshError, sha256Hex } from '@dsh-commons/protocol';
import type {
  CommunityGovernance,
  CommunityGovernanceAgentGrant,
  CommunityGovernanceDecisionWrite,
  CommunityGovernanceDetail,
  CommunityGovernanceProposal,
  CommunityGovernanceProposalWrite,
  CommunityGovernanceTask,
  CommunityRoomAvatar,
} from '@dsh-commons/protocol/community';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service.js';
import { CommunityAuth } from './auth.js';
import { governanceAvatar } from './governance-image.js';
import {
  advanceGovernance,
  projectProposal,
  selectProposalViews,
  type GovernanceProposal,
  type GovernanceSetting,
  type ProposalView,
} from './governance-state.js';
import { getRoom, manageRoom, packagesActive, readRoom, writable, type Room } from './resources.js';
import { change, conflict, iso, one, rows, time, type Queryable } from './store.js';

type Avatar = { version: number; png: Uint8Array | null };
type MemberCredentials = { access?: string; operator?: string };
const encodeImage = (image: Uint8Array | null) =>
  image === null ? null : Buffer.from(image).toString('base64');
const unavailable = () =>
  new DshError(
    'IM_NOT_FOUND',
    'This channel or proposal is unavailable. Open a channel you can access and refresh its proposals.',
  );
const agentRequired = () =>
  new DshError(
    'IM_FORBIDDEN',
    'This Agent credential is invalid or revoked. Ask the channel owner to issue a new credential for this channel.',
  );

function blockedWrites(room: Room): CommunityGovernance['writeBlockedBy'] {
  if (room.state === 'archived') return 'archived';
  if (!packagesActive(room)) return 'inactive-package';
  return undefined;
}

@Injectable()
export class CommunityGovernanceService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CommunityGovernanceService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;

  constructor(
    private readonly database: DbService,
    private readonly auth: CommunityAuth,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      this.running ??= this.tick()
        .catch(() => this.logger.warn('Channel governance settlement failed and will retry'))
        .finally(() => {
          this.running = undefined;
        });
    }, 350);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }

  private async tick() {
    const db = this.database.db;
    if (
      await one(
        db,
        sql`SELECT 1 FROM community_governance_proposals p
          WHERE p.status = 'voting' AND p.closes_at <= statement_timestamp()
            OR p.status IN ('pending', 'approved', 'applied') AND p.restore_at <= statement_timestamp()
          LIMIT 1`,
      )
    ) {
      await change(db, (tx) => advanceGovernance(tx));
    }
  }

  private member<T>(
    roomId: string,
    credentials: MemberCredentials,
    run: (tx: Queryable, actor: string, room: Room) => Promise<T>,
    ownerOnly = false,
  ) {
    return change(this.database.db, async (tx) => {
      const session = await this.auth.session(tx, credentials.access);
      const room = await getRoom(tx, roomId, session.account_id);
      readRoom(room);
      if (room.kind !== 'channel') throw unavailable();
      if (ownerOnly) {
        if (room.role !== 'owner') {
          throw new DshError(
            'IM_FORBIDDEN',
            'Only the channel owner may change governance and its avatar. Contact the channel owner.',
          );
        }
        await this.auth.operator(tx, session, credentials.operator);
        await manageRoom(tx, room, session.account_id);
        writable(room);
      }
      await advanceGovernance(tx, roomId);
      const result = await run(tx, session.account_id, room);
      if (ownerOnly) await advanceGovernance(tx, roomId);
      return result;
    });
  }

  list(roomId: string, access?: string): Promise<CommunityGovernance> {
    return this.member(roomId, { access }, async (tx, actor, room) => {
      const setting = await readSetting(tx, roomId);
      const writeBlockedBy = blockedWrites(room);
      const proposals = await rows<ProposalView>(
        tx,
        sql`${selectProposalViews(actor, writeBlockedBy === undefined)} WHERE p.room_id = ${roomId}
          ORDER BY p.created_at DESC, p.id LIMIT 50`,
      );
      return {
        ...(setting?.rule ? { rule: { text: setting.rule, version: setting.rule_version } } : {}),
        ...(setting?.agent_name ? { agent: { name: setting.agent_name } } : {}),
        writeBlockedBy,
        proposals: proposals.map(projectProposal),
      };
    });
  }

  avatar(roomId: string, access?: string): Promise<CommunityRoomAvatar> {
    return this.member(roomId, { access }, async (tx) => {
      const avatar = await readAvatar(tx, roomId);
      return { version: avatar.version, image: encodeImage(avatar.png) };
    });
  }

  detail(roomId: string, proposalId: string, access?: string): Promise<CommunityGovernanceDetail> {
    return this.member(roomId, { access }, async (tx, actor, room) => {
      const raw = await readProposal(tx, roomId, proposalId);
      return {
        proposal: await view(tx, roomId, proposalId, actor, blockedWrites(room) === undefined),
        candidateImage: Buffer.from(raw.candidate_png).toString('base64'),
        originalImage: encodeImage(raw.original_png),
      };
    });
  }

  rule(roomId: string, text: string | null, credentials: MemberCredentials) {
    return this.member(
      roomId,
      credentials,
      async (tx) => {
        const row = await one<GovernanceSetting>(
          tx,
          sql`INSERT INTO community_governance (room_id, rule, rule_version)
          VALUES (${roomId}, ${text}, 1)
          ON CONFLICT (room_id) DO UPDATE SET rule = EXCLUDED.rule,
            rule_version = community_governance.rule_version
              + CASE WHEN community_governance.rule IS DISTINCT FROM EXCLUDED.rule THEN 1 ELSE 0 END
          RETURNING rule, rule_version`,
        );
        return row?.rule ? { text: row.rule, version: row.rule_version } : null;
      },
      true,
    );
  }

  delegate(
    roomId: string,
    name: string | null,
    credentials: MemberCredentials,
  ): Promise<CommunityGovernanceAgentGrant> {
    return this.member(
      roomId,
      credentials,
      async (tx) => {
        const token = name ? randomBytes(32).toString('base64url') : undefined;
        await tx.execute(sql`INSERT INTO community_governance (room_id, agent_name, agent_digest, agent_version)
        VALUES (${roomId}, ${name}, ${token ? sha256Hex(token) : null}, 1)
        ON CONFLICT (room_id) DO UPDATE SET agent_name = EXCLUDED.agent_name,
          agent_digest = EXCLUDED.agent_digest, agent_version = community_governance.agent_version + 1`);
        return name && token ? { agent: { name }, token } : {};
      },
      true,
    );
  }

  setAvatar(
    roomId: string,
    expectedVersion: number,
    image: string | null,
    credentials: MemberCredentials,
  ): Promise<CommunityRoomAvatar> {
    return this.member(
      roomId,
      credentials,
      async (tx) => {
        if ((await readAvatar(tx, roomId)).version !== expectedVersion) {
          throw conflict('The channel avatar changed. Reload its current version and try again.');
        }
        const version = await writeAvatar(
          tx,
          roomId,
          image === null ? null : governanceAvatar(image),
        );
        return { version, image };
      },
      true,
    );
  }

  propose(roomId: string, input: CommunityGovernanceProposalWrite, access?: string) {
    return this.member(roomId, { access }, async (tx, actor, room) => {
      const prior = await one<GovernanceProposal>(
        tx,
        sql`SELECT * FROM community_governance_proposals WHERE id = ${input.id}`,
      );
      if (prior) {
        if (
          prior.room_id !== roomId ||
          prior.author_id !== actor ||
          prior.text !== input.text ||
          time(prior.closes_at) !== time(input.closesAt) ||
          time(prior.restore_at) !== time(input.restoreAt) ||
          encodeImage(prior.candidate_png) !== input.image
        )
          throw conflict(
            'This proposal number was used for another submission. Start a new proposal.',
          );
        return {
          proposal: await view(tx, roomId, input.id, actor, blockedWrites(room) === undefined),
        };
      }
      writable(room);
      const setting = await readSetting(tx, roomId);
      if (!setting?.rule || !setting.agent_name) {
        throw conflict(
          'Temporary avatar proposals are disabled. Ask the channel owner to set a rule and delegate an Agent.',
        );
      }
      if (
        await one(
          tx,
          sql`SELECT 1 FROM community_governance_proposals WHERE room_id = ${roomId} AND status = 'applied'`,
        )
      ) {
        throw conflict(
          'A temporary channel avatar is in use. Wait for its scheduled restoration before creating a proposal.',
        );
      }
      const closes = new Date(input.closesAt);
      const restore = new Date(input.restoreAt);
      const png = governanceAvatar(input.image);
      const original = await readAvatar(tx, roomId);
      const roster = sql`
        SELECT m.account_id FROM community_room_members m
        JOIN community_rooms r ON r.id = m.room_id
        LEFT JOIN community_space_members s ON s.space_id = r.space_id AND s.account_id = m.account_id
        WHERE r.id = ${roomId} AND m.state = 'active' AND (r.space_id IS NULL OR s.state = 'active')
      `;
      const created = await one(
        tx,
        sql`INSERT INTO community_governance_proposals (
          id, room_id, author_id, text, candidate_png, original_png, original_version,
          rule_version, agent_version, closes_at, restore_at, eligible
        )
        SELECT ${input.id}, ${roomId}, ${actor}, ${input.text}, ${png}, ${original.png},
          ${original.version}, ${setting.rule_version}, ${setting.agent_version}, ${closes}, ${restore},
          (SELECT count(*)::integer FROM (${roster}) members)
        WHERE ${closes}::timestamptz > clock_timestamp() AND ${restore}::timestamptz > ${closes}::timestamptz
        RETURNING id`,
      );
      if (!created)
        throw new DshError(
          'IM_INVALID_INPUT',
          'Choose a future voting deadline and a restoration time after it.',
        );
      await tx.execute(sql`INSERT INTO community_governance_electors (proposal_id, account_id)
        SELECT ${input.id}, members.account_id FROM (${roster}) members`);
      return { proposal: await view(tx, roomId, input.id, actor) };
    });
  }

  vote(
    roomId: string,
    proposalId: string,
    vote: CommunityGovernanceProposal['myVote'],
    access?: string,
  ) {
    return this.member(roomId, { access }, async (tx, actor, room) => {
      writable(room);
      const proposal = await view(tx, roomId, proposalId, actor);
      if (proposal.status !== 'voting') {
        throw conflict('Voting has closed. Open the proposal to see the sealed result.');
      }
      if (!proposal.canVote) {
        throw new DshError(
          'IM_FORBIDDEN',
          'You were outside this proposal’s initial electorate. You can vote on new proposals when eligible.',
        );
      }
      const changed = await one(
        tx,
        sql`UPDATE community_governance_electors e SET vote = ${vote}
        FROM community_governance_proposals p WHERE p.id = e.proposal_id
          AND p.id = ${proposalId} AND p.room_id = ${roomId} AND e.account_id = ${actor}
          AND p.status = 'voting' AND p.closes_at > clock_timestamp()
        RETURNING e.account_id`,
      );
      if (!changed)
        throw conflict('Voting has closed. Open the proposal to see the sealed result.');
      return { proposal: await view(tx, roomId, proposalId, actor) };
    });
  }

  private agent<T>(
    token: string | undefined,
    run: (tx: Queryable, setting: GovernanceSetting) => Promise<T>,
  ) {
    if (!token) throw agentRequired();
    return change(this.database.db, async (tx) => {
      const setting = await one<GovernanceSetting>(
        tx,
        sql`SELECT room_id, rule, rule_version, agent_version
        FROM community_governance WHERE agent_digest = ${sha256Hex(token)}`,
      );
      if (!setting) throw agentRequired();
      await advanceGovernance(tx, setting.room_id);
      return run(tx, setting);
    });
  }

  task(token?: string): Promise<{ task: CommunityGovernanceTask | null }> {
    return this.agent(token, async (tx, setting) => {
      const room = await getRoom(tx, setting.room_id);
      if (!setting.rule || !packagesActive(room)) return { task: null };
      const proposal = await one<GovernanceProposal>(
        tx,
        sql`SELECT * FROM community_governance_proposals
        WHERE room_id = ${room.id} AND rule_version = ${setting.rule_version}
          AND agent_version = ${setting.agent_version} AND status IN ('pending', 'approved')
          AND restore_at > clock_timestamp()
        ORDER BY CASE WHEN status = 'approved' THEN 0 ELSE 1 END, closes_at, id LIMIT 1`,
      );
      if (!proposal || (proposal.status !== 'pending' && proposal.status !== 'approved'))
        return { task: null };
      return {
        task: {
          proposalId: proposal.id,
          roomId: room.id,
          status: proposal.status,
          text: proposal.text,
          rule: { text: setting.rule, version: setting.rule_version },
          candidateImage: Buffer.from(proposal.candidate_png).toString('base64'),
          closesAt: iso(proposal.closes_at),
          restoreAt: iso(proposal.restore_at),
        },
      };
    });
  }

  decide(proposalId: string, input: CommunityGovernanceDecisionWrite, token?: string) {
    return this.agent(token, async (tx, setting) => {
      const proposal = await agentProposal(tx, setting, proposalId);
      if (proposal.status === 'pending') {
        const room = await getRoom(tx, setting.room_id);
        writable(room);
        await tx.execute(sql`UPDATE community_governance_proposals
          SET status = ${input.decision === 'approve' ? 'approved' : 'denied'}, reason = ${input.reason}
          WHERE id = ${proposalId} AND status = 'pending' AND restore_at > clock_timestamp()`);
      } else if (
        (proposal.status === 'approved' &&
          (input.decision !== 'approve' || proposal.reason !== input.reason)) ||
        (proposal.status === 'denied' &&
          (input.decision !== 'deny' || proposal.reason !== input.reason))
      ) {
        throw conflict(
          'This proposal already has an Agent decision. Refresh the task before proceeding.',
        );
      }
      await advanceGovernance(tx, setting.room_id);
      return { proposal: await view(tx, setting.room_id, proposalId) };
    });
  }

  apply(proposalId: string, token?: string) {
    return this.agent(token, async (tx, setting) => {
      const proposal = await agentProposal(tx, setting, proposalId);
      if (proposal.status === 'pending') {
        throw conflict(
          'This proposal has no approval. Review the actual candidate image and submit an approval first.',
        );
      }
      if (proposal.status === 'approved') {
        writable(await getRoom(tx, setting.room_id));
        const candidate = await one<{ candidate_png: Uint8Array }>(
          tx,
          sql`UPDATE community_governance_proposals p
            SET status = 'applied', applied_version = p.original_version + 1,
              receipt = 'The site applied the approved temporary avatar.'
            WHERE p.id = ${proposalId} AND p.status = 'approved' AND p.restore_at > clock_timestamp()
              AND p.original_version = COALESCE((SELECT version FROM community_room_avatars WHERE room_id = p.room_id), 0)
            RETURNING candidate_png`,
        );
        if (candidate) await writeAvatar(tx, setting.room_id, Buffer.from(candidate.candidate_png));
        await advanceGovernance(tx, setting.room_id);
      }
      return { proposal: await view(tx, setting.room_id, proposalId) };
    });
  }
}

async function readSetting(tx: Queryable, roomId: string) {
  return one<GovernanceSetting>(
    tx,
    sql`SELECT room_id, rule, rule_version, agent_name, agent_version
    FROM community_governance WHERE room_id = ${roomId}`,
  );
}

async function readProposal(tx: Queryable, roomId: string, proposalId: string) {
  const result = await one<GovernanceProposal>(
    tx,
    sql`SELECT * FROM community_governance_proposals
    WHERE room_id = ${roomId} AND id = ${proposalId}`,
  );
  if (!result) throw unavailable();
  return result;
}

async function view(
  tx: Queryable,
  roomId: string,
  proposalId: string,
  actor?: string,
  allowVotes = true,
) {
  const proposal = await one<ProposalView>(
    tx,
    sql`${selectProposalViews(actor, allowVotes)}
    WHERE p.room_id = ${roomId} AND p.id = ${proposalId}`,
  );
  if (!proposal) throw unavailable();
  return projectProposal(proposal);
}

async function agentProposal(tx: Queryable, setting: GovernanceSetting, proposalId: string) {
  const proposal = await view(tx, setting.room_id, proposalId);
  if (proposal.yes <= Math.floor(proposal.eligible / 2) || proposal.status === 'voting') {
    throw unavailable();
  }
  if (
    proposal.ruleVersion !== setting.rule_version ||
    !(await one(
      tx,
      sql`SELECT 1 FROM community_governance_proposals
      WHERE id = ${proposalId} AND agent_version = ${setting.agent_version}`,
    ))
  ) {
    throw conflict('The channel rule or delegation changed. Refresh the Agent task list.');
  }
  return proposal;
}

async function readAvatar(tx: Queryable, roomId: string): Promise<Avatar> {
  return (
    (await one<Avatar>(
      tx,
      sql`SELECT png, version FROM community_room_avatars WHERE room_id = ${roomId}`,
    )) ?? { version: 0, png: null }
  );
}

async function writeAvatar(tx: Queryable, roomId: string, image: Buffer | null) {
  const row = await one<{ version: number }>(
    tx,
    sql`INSERT INTO community_room_avatars (room_id, png, version)
    VALUES (${roomId}, ${image}, 1) ON CONFLICT (room_id) DO UPDATE
    SET png = EXCLUDED.png, version = community_room_avatars.version + 1 RETURNING version`,
  );
  if (!row) throw Error('The avatar update did not return a version.');
  return row.version;
}
