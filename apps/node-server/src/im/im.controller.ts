import { nodeIdSchema } from '@dsh-commons/protocol';
import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AdminTokenGuard } from '../common/admin-token.guard.js';
import { channelIdParamSchema, ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { ChannelCatalogService } from './channel-catalog.service.js';

const publishBodySchema = z.object({ peerNodeId: nodeIdSchema });

@ApiTags('im')
@Controller('v1/im/channels')
@UseGuards(AdminTokenGuard)
export class ImController {
  constructor(private readonly channels: ChannelCatalogService) {}

  @Post(':channelId/publish')
  async publishCatalog(
    @Param(new ZodValidationPipe(channelIdParamSchema)) params: { channelId: string },
    @Body(new ZodValidationPipe(publishBodySchema)) body: z.output<typeof publishBodySchema>,
  ): Promise<Awaited<ReturnType<ChannelCatalogService['publishPeerCatalog']>>> {
    return this.channels.publishPeerCatalog({
      channelId: params.channelId,
      peerNodeId: body.peerNodeId,
    });
  }

  @Get(':channelId/messages')
  async messages(
    @Param(new ZodValidationPipe(channelIdParamSchema)) params: { channelId: string },
  ): Promise<{ messages: unknown[] }> {
    return { messages: await this.channels.messages(params.channelId) };
  }

  @Get(':channelId/members')
  async members(
    @Param(new ZodValidationPipe(channelIdParamSchema)) params: { channelId: string },
  ): Promise<{ members: string[] }> {
    return { members: await this.channels.members(params.channelId) };
  }
}
