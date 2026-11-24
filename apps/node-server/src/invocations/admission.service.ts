import { DshError } from '@dsh-commons/protocol';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { APP_CONFIG } from '../common/tokens.js';
import type { AppConfig } from '../config/env.js';
import { DbService } from '../db/db.service.js';

@Injectable()
export class InvocationAdmission {
  constructor(
    private readonly database: DbService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async reserve(issuer: string, capabilityId: string): Promise<void> {
    const { rows } = await this.database.db.execute(sql`
      INSERT INTO invocation_windows (issuer, capability_id, window_start, used)
      VALUES (${issuer}, ${capabilityId}, date_trunc('minute', statement_timestamp()), 1)
      ON CONFLICT (issuer, capability_id, window_start) DO UPDATE
        SET used = invocation_windows.used + 1
        WHERE invocation_windows.used < ${this.config.invocationLimitPerMinute}
      RETURNING used
    `);
    if (rows.length === 0) {
      throw new DshError('INVOCATION_RATE_LIMITED', 'Capability invocation quota is exhausted', {
        retryAfterSeconds: 60,
      });
    }
  }
}
