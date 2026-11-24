import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AdminTokenGuard } from '../common/admin-token.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AuditService } from './audit.service.js';

const auditQuerySchema = z.object({
  requestId: z.string().min(1).max(128).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
const exportQuerySchema = auditQuerySchema.extend({
  cursor: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,160}$/)
    .optional(),
});

@ApiTags('audit')
@Controller('v1/audit')
@UseGuards(AdminTokenGuard)
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get('invocations')
  async list(
    @Query(new ZodValidationPipe(auditQuerySchema)) query: z.output<typeof auditQuerySchema>,
  ): Promise<{ invocations: unknown[] }> {
    return { invocations: await this.audit.list(query) };
  }

  @Get('invocations/export')
  @Header('Cache-Control', 'no-store')
  export(
    @Query(new ZodValidationPipe(exportQuerySchema)) query: z.output<typeof exportQuerySchema>,
  ) {
    return this.audit.exportPage(query);
  }
}
