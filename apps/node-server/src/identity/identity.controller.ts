import { Controller, Get, Header, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AppConfig } from '../config/env.js';
import { Inject } from '@nestjs/common';
import { APP_CONFIG } from '../common/tokens.js';
import type { NodeDescriptor } from '@dsh-commons/protocol';
import { IdentityService } from './identity.service.js';
import { NodeSettingsService } from './node-settings.service.js';

@ApiTags('identity')
@Controller()
export class IdentityController {
  constructor(
    private readonly identity: IdentityService,
    private readonly settings: NodeSettingsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get('.well-known/dsh-commons')
  @Header('Cache-Control', 'no-store')
  async descriptor(@Req() request: Request): Promise<NodeDescriptor> {
    const { settings } = await this.settings.read();
    return this.identity.descriptor(this.baseUrl(request), settings.nodeName);
  }

  private baseUrl(request: Request): string {
    if (this.config.publicBaseUrl) return this.config.publicBaseUrl;
    const host = request.header('host') ?? `${this.config.host}:${this.config.port}`;
    return `${request.protocol}://${host}`;
  }
}
