import {
  capabilityManifestSchema,
  CATALOG_PAGE_SIZE,
  catalogCursorSchema,
} from '@dsh-commons/protocol';
import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AdminTokenGuard } from '../common/admin-token.guard.js';
import { capabilityPathSchema, ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CatalogService } from './catalog.service.js';

const catalogQuery = z.object({
  limit: z.coerce.number().int().min(1).max(CATALOG_PAGE_SIZE).default(CATALOG_PAGE_SIZE),
  cursor: catalogCursorSchema.optional(),
});

@ApiTags('catalog')
@Controller('v1/catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Post('capabilities')
  @UseGuards(AdminTokenGuard)
  async publish(
    @Body(new ZodValidationPipe(capabilityManifestSchema))
    manifest: Parameters<CatalogService['publish']>[0],
  ): Promise<{ capability: { id: string; version: string; status: string } }> {
    const row = await this.catalog.publish(manifest);
    return { capability: { id: row.id, version: row.version, status: row.status } };
  }

  @Get('capabilities')
  async list(@Query(new ZodValidationPipe(catalogQuery)) query: z.infer<typeof catalogQuery>) {
    return this.catalog.buildCatalogResponse(query);
  }

  @Get('capabilities/:id/:version')
  async get(
    @Param(new ZodValidationPipe(capabilityPathSchema)) path: { id: string; version: string },
  ): Promise<{ manifest: unknown; status: string }> {
    const row = await this.catalog.find(path.id, path.version);
    if (!row) {
      const resolveAttempt = await this.catalog.resolve(path.id, path.version);
      return { manifest: resolveAttempt.manifest, status: resolveAttempt.status };
    }
    return { manifest: row.manifest, status: row.status };
  }

  @Delete('capabilities/:id/:version')
  @UseGuards(AdminTokenGuard)
  async retire(
    @Param(new ZodValidationPipe(capabilityPathSchema)) path: { id: string; version: string },
  ): Promise<{ capability: { id: string; version: string; status: string } }> {
    const row = await this.catalog.retire(path.id, path.version);
    return { capability: { id: row.id, version: row.version, status: row.status } };
  }
}
