import { DshError } from '@dsh-commons/protocol';
import { Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { EnvelopeAuthGuard } from './envelope-auth.guard.js';
import type { DshRequest, InvocationResponse } from './invocation.types.js';
import { InvocationService } from './invocation.service.js';

@ApiTags('invocations')
@Controller('v1/invocations')
export class InvocationController {
  constructor(private readonly invocations: InvocationService) {}

  /**
   * The envelope is parsed and authenticated by `EnvelopeAuthGuard` before this
   * handler runs; the handler only routes the already-authorised request.
   */
  @Post()
  @HttpCode(200)
  @UseGuards(EnvelopeAuthGuard)
  async invoke(@Req() request: DshRequest): Promise<InvocationResponse> {
    const context = request.dsh;
    if (!context) {
      throw new DshError('INTERNAL_ERROR', 'invocation context missing');
    }
    return this.invocations.invoke(context);
  }
}
