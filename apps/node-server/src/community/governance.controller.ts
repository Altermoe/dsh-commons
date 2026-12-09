import {
  communityGovernanceAgentWriteSchema,
  communityGovernanceDecisionWriteSchema,
  communityGovernanceProposalWriteSchema,
  communityGovernanceRuleWriteSchema,
  communityGovernanceVoteWriteSchema,
  communityIdSchema,
  communityRoomAvatarWriteSchema,
} from '@dsh-commons/protocol/community';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { operator } from './controller.js';
import { CommunityGovernanceService } from './governance.js';
import { bearer, parse } from './store.js';

const access = (request: Request) => bearer(request.get('authorization'));
const credentials = (request: Request) => ({
  access: access(request),
  operator: operator(request),
});
const ids = z.strictObject({ roomId: communityIdSchema, proposalId: communityIdSchema });

@Controller('v1/community')
export class CommunityGovernanceController {
  constructor(private readonly governance: CommunityGovernanceService) {}

  @Get('rooms/:roomId/governance')
  @Header('Cache-Control', 'no-store')
  list(@Param('roomId') roomId: string, @Req() request: Request) {
    return this.governance.list(parse(communityIdSchema, roomId), access(request));
  }

  @Get('rooms/:roomId/avatar')
  @Header('Cache-Control', 'no-store')
  avatar(@Param('roomId') roomId: string, @Req() request: Request) {
    return this.governance.avatar(parse(communityIdSchema, roomId), access(request));
  }

  @Get('rooms/:roomId/governance/proposals/:proposalId')
  @Header('Cache-Control', 'no-store')
  detail(@Param() path: unknown, @Req() request: Request) {
    const { roomId, proposalId } = parse(ids, path);
    return this.governance.detail(roomId, proposalId, access(request));
  }

  @Put('rooms/:roomId/governance/rule')
  async rule(
    @Param('roomId') roomId: string,
    @Body() body: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const { text } = parse(communityGovernanceRuleWriteSchema, body);
    response.json(
      await this.governance.rule(parse(communityIdSchema, roomId), text, credentials(request)),
    );
  }

  @Put('rooms/:roomId/governance/agent')
  @Header('Cache-Control', 'no-store')
  agent(@Param('roomId') roomId: string, @Body() body: unknown, @Req() request: Request) {
    const { name } = parse(communityGovernanceAgentWriteSchema, body);
    return this.governance.delegate(parse(communityIdSchema, roomId), name, credentials(request));
  }

  @Put('rooms/:roomId/governance/avatar')
  @Header('Cache-Control', 'no-store')
  setAvatar(@Param('roomId') roomId: string, @Body() body: unknown, @Req() request: Request) {
    const { expectedVersion, image } = parse(communityRoomAvatarWriteSchema, body);
    return this.governance.setAvatar(
      parse(communityIdSchema, roomId),
      expectedVersion,
      image,
      credentials(request),
    );
  }

  @Post('rooms/:roomId/governance/proposals')
  @HttpCode(200)
  propose(@Param('roomId') roomId: string, @Body() body: unknown, @Req() request: Request) {
    return this.governance.propose(
      parse(communityIdSchema, roomId),
      parse(communityGovernanceProposalWriteSchema, body),
      access(request),
    );
  }

  @Put('rooms/:roomId/governance/proposals/:proposalId/vote')
  vote(@Param() path: unknown, @Body() body: unknown, @Req() request: Request) {
    const { roomId, proposalId } = parse(ids, path);
    return this.governance.vote(
      roomId,
      proposalId,
      parse(communityGovernanceVoteWriteSchema, body).vote,
      access(request),
    );
  }

  @Get('governance/agent/tasks')
  @Header('Cache-Control', 'no-store')
  task(@Req() request: Request) {
    return this.governance.task(access(request));
  }

  @Put('governance/agent/proposals/:proposalId/decision')
  decide(@Param('proposalId') proposalId: string, @Body() body: unknown, @Req() request: Request) {
    return this.governance.decide(
      parse(communityIdSchema, proposalId),
      parse(communityGovernanceDecisionWriteSchema, body),
      access(request),
    );
  }

  @Post('governance/agent/proposals/:proposalId/apply')
  @HttpCode(200)
  apply(@Param('proposalId') proposalId: string, @Body() body: unknown, @Req() request: Request) {
    parse(z.strictObject({}).optional(), body);
    return this.governance.apply(parse(communityIdSchema, proposalId), access(request));
  }
}
