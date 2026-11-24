import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AdminTokenGuard } from '../common/admin-token.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { createPeerSchema, PeersService, rolloverSchema } from './peers.service.js';
import { RemoteCatalogService } from './remote-catalog.service.js';

const nodeIdParamSchema = z.object({ nodeId: z.string().min(4).max(80) });
const listQuerySchema = z.object({
  includeRevoked: z.stringbool().default(false),
});

@ApiTags('peers')
@Controller('v1/peers')
@UseGuards(AdminTokenGuard)
export class PeersController {
  constructor(
    private readonly peers: PeersService,
    private readonly remoteCatalog: RemoteCatalogService,
  ) {}

  @Post()
  async create(
    @Body(new ZodValidationPipe(createPeerSchema)) body: z.output<typeof createPeerSchema>,
  ): Promise<{ peer: unknown }> {
    const row = await this.peers.upsert(body);
    return { peer: row };
  }

  @Get()
  async list(
    @Query(new ZodValidationPipe(listQuerySchema)) query: { includeRevoked: boolean },
  ): Promise<{ peers: unknown[] }> {
    return { peers: await this.peers.list(query.includeRevoked) };
  }

  @Delete(':nodeId')
  async revoke(
    @Param(new ZodValidationPipe(nodeIdParamSchema)) params: { nodeId: string },
  ): Promise<{ peer: { nodeId: string; revokedAt: string | null } }> {
    const row = await this.peers.revoke(params.nodeId);
    return { peer: { nodeId: row.nodeId, revokedAt: row.revokedAt?.toISOString() ?? null } };
  }

  @Get(':nodeId/catalog')
  async catalog(
    @Param(new ZodValidationPipe(nodeIdParamSchema)) params: { nodeId: string },
  ): Promise<Awaited<ReturnType<RemoteCatalogService['fetchPeerCatalog']>>> {
    return this.remoteCatalog.fetchPeerCatalog(params.nodeId);
  }

  @Post(':nodeId/rollover')
  rollover(
    @Param(new ZodValidationPipe(nodeIdParamSchema)) params: { nodeId: string },
    @Body(new ZodValidationPipe(rolloverSchema)) body: z.infer<typeof rolloverSchema>,
  ) {
    return this.peers.rollover(params.nodeId, body);
  }
}

@ApiTags('catalog')
@Controller('v1/catalog')
@UseGuards(AdminTokenGuard)
export class RemoteCatalogController {
  constructor(private readonly remoteCatalog: RemoteCatalogService) {}

  @Get('remote/:nodeId')
  async fetch(
    @Param(new ZodValidationPipe(nodeIdParamSchema)) params: { nodeId: string },
  ): Promise<Awaited<ReturnType<RemoteCatalogService['fetchPeerCatalog']>>> {
    return this.remoteCatalog.fetchPeerCatalog(params.nodeId);
  }
}
