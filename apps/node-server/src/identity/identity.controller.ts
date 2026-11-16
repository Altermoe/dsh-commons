import { Controller, Get, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AppConfig } from '../config/env.js';
import { Inject } from '@nestjs/common';
import { APP_CONFIG } from '../common/tokens.js';
import type { NodeDescriptor } from '@dsh-commons/protocol';
import { IdentityService } from './identity.service.js';

@ApiTags('identity')
@Controller()
export class IdentityController {
  constructor(
    private readonly identity: IdentityService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get('.well-known/dsh-commons')
  descriptor(@Req() request: Request): NodeDescriptor {
    return this.identity.descriptor(this.baseUrl(request));
  }

  private baseUrl(request: Request): string {
    if (this.config.publicBaseUrl) return this.config.publicBaseUrl;
    const host = request.header('host') ?? `${this.config.host}:${this.config.port}`;
    return `${request.protocol}://${host}`;
  }
}
