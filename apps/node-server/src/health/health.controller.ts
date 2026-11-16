import { Controller, Get, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { DbService } from '../db/db.service.js';
import { IdentityService } from '../identity/identity.service.js';

@ApiTags('health')
@Controller()
export class HealthController {
  constructor(
    private readonly db: DbService,
    private readonly identity: IdentityService,
  ) {}

  @Get('health')
  health(): { status: 'ok'; nodeId: string; uptimeSeconds: number } {
    return {
      status: 'ok',
      nodeId: this.identity.nodeId,
      uptimeSeconds: Math.round(process.uptime()),
    };
  }

  @Get('ready')
  async ready(@Res({ passthrough: true }) response: Response): Promise<{
    status: 'ready' | 'not_ready';
    database: 'ok' | 'unavailable';
  }> {
    try {
      await this.db.ping();
      return { status: 'ready', database: 'ok' };
    } catch {
      response.status(503);
      return { status: 'not_ready', database: 'unavailable' };
    }
  }
}
