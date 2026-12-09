import type { CommunityGovernanceProposal } from '@dsh-commons/protocol/community';
import { sql } from 'drizzle-orm';
import { iso, type Queryable } from './store.js';

type ProposalStatus = CommunityGovernanceProposal['status'];
export type GovernanceProposal = {
  id: string;
  room_id: string;
  author_id: string;
  text: string;
  candidate_png: Uint8Array;
  original_png: Uint8Array | null;
  original_version: number;
  rule_version: number;
  agent_version: number;
  closes_at: Date;
  restore_at: Date;
  status: ProposalStatus;
};
export type GovernanceSetting = {
  room_id: string;
  rule: string | null;
  rule_version: number;
  agent_name: string | null;
  agent_version: number;
};
export type ProposalView = Omit<
  GovernanceProposal,
  'candidate_png' | 'original_png' | 'original_version' | 'agent_version'
> & {
  eligible: number;
  yes: number;
  no: number;
  can_vote: boolean;
  my_vote: CommunityGovernanceProposal['myVote'];
  reason: string | null;
  receipt: string | null;
};

export function selectProposalViews(actor?: string, allowVotes = true) {
  return sql`
    SELECT p.id, p.room_id, p.author_id, p.text, p.rule_version, p.closes_at, p.restore_at,
      p.status, p.eligible, p.reason, p.receipt, own.vote AS my_vote,
      ${allowVotes} AND p.status = 'voting' AND COALESCE(own.room_active AND own.space_active, false) AS can_vote,
      CASE WHEN p.status = 'voting' THEN live.yes ELSE p.yes END AS yes,
      CASE WHEN p.status = 'voting' THEN live.no ELSE p.no END AS no
    FROM community_governance_proposals p
    LEFT JOIN community_governance_electors own ON own.proposal_id = p.id
      AND own.account_id = ${actor ?? null}
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE e.vote = 'yes')::integer AS yes,
        count(*) FILTER (WHERE e.vote = 'no')::integer AS no
      FROM community_governance_electors e
      WHERE p.status = 'voting' AND e.proposal_id = p.id AND e.room_active AND e.space_active
    ) live
  `;
}

export function projectProposal(p: ProposalView): CommunityGovernanceProposal {
  return {
    id: p.id,
    text: p.text,
    authorId: p.author_id,
    status: p.status,
    eligible: p.eligible,
    yes: p.yes,
    no: p.no,
    canVote: p.can_vote,
    myVote: p.my_vote,
    closesAt: iso(p.closes_at),
    restoreAt: iso(p.restore_at),
    ruleVersion: p.rule_version,
    reason: p.reason ?? undefined,
    receipt: p.receipt ?? undefined,
  };
}

export async function advanceGovernance(tx: Queryable, roomId?: string) {
  const room = roomId ? sql`AND p.room_id = ${roomId}` : sql``;
  await tx.execute(sql`
    WITH tallies AS (
      SELECT p.id, count(*) FILTER (WHERE e.vote = 'yes')::integer AS yes,
        count(*) FILTER (WHERE e.vote = 'no')::integer AS no
      FROM community_governance_proposals p
      LEFT JOIN community_governance_electors e
        ON e.proposal_id = p.id AND e.room_active AND e.space_active
      WHERE p.status = 'voting' AND p.closes_at <= clock_timestamp() ${room}
      GROUP BY p.id
    )
    UPDATE community_governance_proposals p
    SET yes = tally.yes, no = tally.no,
      status = CASE WHEN tally.yes > p.eligible / 2 THEN 'pending' ELSE 'rejected' END
    FROM tallies tally WHERE p.id = tally.id AND p.status = 'voting'
  `);
  await tx.execute(sql`
    WITH restored AS (
      UPDATE community_room_avatars a
      SET png = p.original_png, version = a.version + 1
      FROM community_governance_proposals p
      WHERE p.room_id = a.room_id AND p.status = 'applied' ${room}
        AND p.applied_version = a.version AND p.restore_at <= clock_timestamp()
      RETURNING p.id
    )
    UPDATE community_governance_proposals p
    SET status = 'restored', receipt = 'The site restored the original channel avatar.'
    FROM restored WHERE p.id = restored.id AND p.status = 'applied'
  `);
  await tx.execute(sql`
    WITH outdated AS (
      SELECT p.id, CASE
        WHEN p.restore_at <= clock_timestamp() THEN 'expired'
        WHEN p.original_version <> COALESCE(a.version, 0) THEN 'superseded'
        ELSE 'invalidated'
      END AS next
      FROM community_governance_proposals p JOIN community_governance g ON g.room_id = p.room_id
      JOIN community_rooms r ON r.id = p.room_id
      LEFT JOIN community_room_avatars a ON a.room_id = p.room_id
      WHERE p.status IN ('pending', 'approved') ${room} AND (
        p.restore_at <= clock_timestamp() OR p.original_version <> COALESCE(a.version, 0)
        OR g.rule_version <> p.rule_version OR g.agent_version <> p.agent_version
        OR r.kind <> 'channel' OR r.state <> 'active' OR r.encrypted
      )
    )
    UPDATE community_governance_proposals p
    SET status = outdated.next, receipt = CASE outdated.next
      WHEN 'expired' THEN 'The temporary avatar period ended before application. Start a new proposal with new times.'
      WHEN 'superseded' THEN 'The channel avatar changed before application. Create a new proposal for the current avatar.'
      ELSE 'The channel, its rule or its Agent delegation changed. Check the channel settings and start a new proposal.'
    END
    FROM outdated WHERE p.id = outdated.id AND p.status IN ('pending', 'approved')
  `);
  await tx.execute(sql`
    UPDATE community_governance_proposals p
    SET status = 'superseded', receipt = 'The channel avatar changed after application. The site kept the newer avatar.'
    FROM community_room_avatars a
    WHERE p.room_id = a.room_id AND p.status = 'applied' ${room}
      AND p.applied_version <> a.version
  `);
}
