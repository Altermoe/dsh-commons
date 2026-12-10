import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { APP_CONFIG } from '../common/tokens.js';
import type { AppConfig } from '../config/env.js';
import { DbService } from '../db/db.service.js';
import { NodeSettingsService } from '../identity/node-settings.service.js';

const days = 86_400_000;
const monthStart = (date: Date, offset = 0) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1));
const nameOf = (date: Date) => `invocations_m${date.toISOString().slice(0, 7).replace('-', '')}`;

@Injectable()
export class AuditMaintenance implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(AuditMaintenance.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;

  constructor(
    private readonly database: DbService,
    private readonly settings: NodeSettingsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      this.running ??= this.sweep()
        .catch(() => this.log.error('Audit and invocation cleanup failed'))
        .finally(() => {
          this.running = undefined;
        });
    }, 60_000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }

  async sweep(now = new Date()) {
    const start = monthStart(now, 1);
    const end = monthStart(now, 2);
    await this.database.db.transaction(async (tx) => {
      const lock = await tx.execute<{ acquired: boolean }>(
        sql`SELECT pg_try_advisory_xact_lock(650051379) AS acquired`,
      );
      if (!lock.rows[0]?.acquired) return;
      const {
        settings: { logRetentionDays, logMaxSizeMb },
      } = await this.settings.read(tx);
      const partitions = await tx.execute<{ name: string }>(sql`
        SELECT c.relname AS name FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
        WHERE i.inhparent = 'invocations'::regclass AND c.relname ~ '^invocations_m[0-9]{6}$'
      `);
      const upcoming = nameOf(start);
      if (!partitions.rows.some((row) => row.name === upcoming)) {
        await tx.execute(sql`CREATE TABLE ${sql.identifier(upcoming)} PARTITION OF invocations
          FOR VALUES FROM (${sql.raw(`'${start.toISOString()}'`)})
          TO (${sql.raw(`'${end.toISOString()}'`)})`);
      }
      if (logRetentionDays > 0) {
        const cutoff = new Date(now.getTime() - logRetentionDays * days);
        for (const { name } of partitions.rows) {
          const month = name.slice(-6);
          const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(4)), 1));
          if (next <= cutoff) await tx.execute(sql`DROP TABLE ${sql.identifier(name)}`);
        }
        await tx.execute(
          sql`DELETE FROM invocations WHERE created_at < ${cutoff.toISOString()}::timestamptz`,
        );
      }
      if (logMaxSizeMb > 0) {
        // Cap the UTF-8 size of serialized audit records, keeping the newest first.
        await tx.execute(sql`
          DELETE FROM invocations target USING (
            SELECT i.invocation_id, i.created_at, sum(octet_length(row_to_json(i)::text)) OVER (
              ORDER BY i.created_at DESC, i.invocation_id DESC
            ) AS total_bytes
            FROM invocations i
          ) sized WHERE sized.total_bytes > ${logMaxSizeMb * 1_048_576}::bigint
            AND (sized.invocation_id, sized.created_at) = (target.invocation_id, target.created_at)
        `);
      }
      await tx.execute(
        sql`DELETE FROM invocation_windows WHERE window_start < now() - interval '3 minutes'`,
      );
      const expired = new Date(now.getTime() - this.config.clockSkewMs).toISOString();
      await tx.execute(sql`DELETE FROM seen_nonces WHERE expires_at < ${expired}::timestamptz`);
    });
  }
}
