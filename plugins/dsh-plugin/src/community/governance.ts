import { DshError } from '@dsh-commons/protocol';
import {
  communityGovernanceAgentGrantSchema,
  communityGovernanceAgentWriteSchema,
  communityGovernanceDetailSchema,
  communityGovernanceProposalSchema,
  communityGovernanceProposalWriteSchema,
  communityGovernanceRuleSchema,
  communityGovernanceRuleWriteSchema,
  communityGovernanceSchema,
  communityGovernanceVoteWriteSchema,
  communityIdSchema,
  communityRoomAvatarSchema,
  communityRoomAvatarWriteSchema,
  type CommunityGovernanceProposal,
} from '@dsh-commons/protocol/community';
import { z } from 'zod';
import type { CommunitySites, VerifiedSession } from './sites.js';

function invalidRequest(): never {
  throw new DshError('IM_INVALID_INPUT', 'Check the channel governance request and try again.');
}

function checked<T>(schema: z.ZodType<T>, input: unknown) {
  const parsed = schema.safeParse(input);
  return parsed.success ? parsed.data : invalidRequest();
}

const proposalResult = z.object({ proposal: communityGovernanceProposalSchema });
const noStore = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

export async function governanceRequest(
  sites: CommunitySites,
  auth: VerifiedSession,
  roomId: string,
  request: Request,
  query: URLSearchParams,
  accountRef: (id: string) => string,
): Promise<Response> {
  const base = `/rooms/${roomId}/governance`;
  const view = query.get('view');
  const proposalPath = () =>
    `${base}/proposals/${checked(communityIdSchema, query.get('proposal'))}`;
  const project = (proposal: CommunityGovernanceProposal) => ({
    ...proposal,
    authorId: accountRef(proposal.authorId),
  });
  const json = (value: unknown) => Response.json(value, { headers: noStore });

  if (request.method === 'GET') {
    if (view === 'avatar') {
      const avatar = await sites.call(
        auth.site,
        `/rooms/${roomId}/avatar`,
        communityRoomAvatarSchema,
        {
          auth,
        },
      );
      if (!avatar.image) return new Response(null, { status: 404, headers: noStore });
      return new Response(new Uint8Array(Buffer.from(avatar.image, 'base64')), {
        headers: { ...noStore, 'content-type': 'image/png' },
      });
    }
    if (view === 'proposal') {
      const detail = await sites.call(auth.site, proposalPath(), communityGovernanceDetailSchema, {
        auth,
      });
      return json({ ...detail, proposal: project(detail.proposal) });
    }
    if (view !== null) invalidRequest();
    const governance = await sites.call(auth.site, base, communityGovernanceSchema, { auth });
    return json({ ...governance, proposals: governance.proposals.map(project) });
  }

  const body: unknown = await request.json().catch(() => undefined);
  if (request.method === 'POST' && view === 'proposal') {
    const { proposal } = await sites.call(auth.site, `${base}/proposals`, proposalResult, {
      method: 'POST',
      auth,
      data: checked(communityGovernanceProposalWriteSchema, body),
    });
    return json({ proposal: project(proposal) });
  }
  if (request.method !== 'PUT') invalidRequest();

  const write = { method: 'PUT' as const, auth };
  if (view === 'rule') {
    return json(
      await sites.call(auth.site, `${base}/rule`, communityGovernanceRuleSchema.nullable(), {
        ...write,
        data: checked(communityGovernanceRuleWriteSchema, body),
      }),
    );
  }
  if (view === 'agent') {
    return json(
      await sites.call(auth.site, `${base}/agent`, communityGovernanceAgentGrantSchema, {
        ...write,
        data: checked(communityGovernanceAgentWriteSchema, body),
      }),
    );
  }
  if (view === 'avatar') {
    return json(
      await sites.call(auth.site, `${base}/avatar`, communityRoomAvatarSchema, {
        ...write,
        data: checked(communityRoomAvatarWriteSchema, body),
      }),
    );
  }
  if (view === 'vote') {
    const { proposal } = await sites.call(auth.site, `${proposalPath()}/vote`, proposalResult, {
      ...write,
      data: checked(communityGovernanceVoteWriteSchema, body),
    });
    return json({ proposal: project(proposal) });
  }
  return invalidRequest();
}
