import { capabilityIdSchema, scopeSchema, subjectSchema } from '@dsh-commons/protocol';
import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AdminTokenGuard } from '../common/admin-token.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { GrantsService } from './grants.service.js';

export const createGrantSchema = z.object({
  subject: subjectSchema,
  capabilityId: capabilityIdSchema,
  scopes: z.array(scopeSchema).min(1).max(32),
  expiresAt: z.iso.datetime().optional(),
});

const grantIdParamSchema = z.object({ grantId: z.uuid() });
const limitQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) });

@ApiTags('grants')
@Controller('v1/grants')
@UseGuards(AdminTokenGuard)
export class GrantsController {
  constructor(private readonly grants: GrantsService) {}

  @Post()
  async create(
    @Body(new ZodValidationPipe(createGrantSchema)) body: z.output<typeof createGrantSchema>,
  ): Promise<{
    grant: {
      grantId: string;
      subject: string;
      capabilityId: string;
      scopes: string[];
      expiresAt: string | null;
      issuedAt: string;
    };
  }> {
    const row = await this.grants.create(body);
    return {
      grant: {
        grantId: row.grantId,
        subject: row.subject,
        capabilityId: row.capabilityId,
        scopes: row.scopes,
        expiresAt: row.expiresAt?.toISOString() ?? null,
        issuedAt: row.issuedAt.toISOString(),
      },
    };
  }

  @Get()
  async list(
    @Query(new ZodValidationPipe(limitQuerySchema)) query: { limit: number },
  ): Promise<{ grants: unknown[] }> {
    const rows = await this.grants.list(query.limit);
    return { grants: rows };
  }

  @Delete(':grantId')
  async revoke(
    @Param(new ZodValidationPipe(grantIdParamSchema)) params: { grantId: string },
  ): Promise<{ grant: { grantId: string; revokedAt: string | null } }> {
    const row = await this.grants.revoke(params.grantId);
    return { grant: { grantId: row.grantId, revokedAt: row.revokedAt?.toISOString() ?? null } };
  }
}
