import { Controller, Get, Header, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { NodeIam } from '../common/node-iam.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { GrantsService } from '../grants/grants.service.js';

const querySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

@Controller('v1/me')
export class SubjectController {
  constructor(
    private readonly iam: NodeIam,
    private readonly grants: GrantsService,
    private readonly audit: AuditService,
  ) {}

  @Get('grants')
  @Header('Cache-Control', 'no-store')
  async myGrants(
    @Req() request: Request,
    @Query(new ZodValidationPipe(querySchema)) query: z.infer<typeof querySchema>,
  ) {
    const subject = await this.iam.authorize(request.header('authorization'), 'dsh.read');
    return { grants: await this.grants.listForSubject(subject, query.limit) };
  }

  @Get('audit/invocations')
  @Header('Cache-Control', 'no-store')
  async myInvocations(
    @Req() request: Request,
    @Query(new ZodValidationPipe(querySchema)) query: z.infer<typeof querySchema>,
  ) {
    const subject = await this.iam.authorize(request.header('authorization'), 'dsh.read');
    return { invocations: await this.audit.list({ limit: query.limit, subject }) };
  }
}
