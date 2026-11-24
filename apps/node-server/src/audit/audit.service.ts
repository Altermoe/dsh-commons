import { DshError, type ErrorCode, type JsonValue } from '@dsh-commons/protocol';
import { Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { DbService } from '../db/db.service.js';
import { invocations, type InvocationRow } from '../db/schema.js';

export type AuditDecision = 'allowed' | 'denied';
export type AuditOutcome = 'succeeded' | 'failed' | 'timed_out' | 'rejected';
const exportCursor = z.tuple([z.iso.datetime(), z.uuid()]);

export interface AuditEntry {
  requestId: string;
  issuer?: string | null;
  audience?: string | null;
  capabilityId?: string | null;
  capabilityVersion?: string | null;
  subject?: string | null;
  scopes: string[];
  requestHash: string;
  decision: AuditDecision;
  outcome: AuditOutcome;
  errorCode?: ErrorCode | null;
  httpStatus: number;
  durationMs: number;
  resultSummary?: JsonValue;
}

/**
 * Audit rows deliberately carry only a request hash and a provider supplied
 * summary - never the request payload or the capability output.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly db: DbService) {}

  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.db.db.insert(invocations).values({
        requestId: entry.requestId,
        issuer: entry.issuer ?? null,
        audience: entry.audience ?? null,
        capabilityId: entry.capabilityId ?? null,
        capabilityVersion: entry.capabilityVersion ?? null,
        subject: entry.subject ?? null,
        scopes: entry.scopes,
        requestHash: entry.requestHash,
        decision: entry.decision,
        outcome: entry.outcome,
        errorCode: entry.errorCode ?? null,
        httpStatus: entry.httpStatus,
        durationMs: entry.durationMs,
        resultSummary: entry.resultSummary ?? null,
      });
    } catch (error) {
      this.logger.error(
        `failed to persist audit record for request ${entry.requestId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async list(
    filter: { requestId?: string; subject?: string; limit?: number } = {},
  ): Promise<InvocationRow[]> {
    const limit = filter.limit ?? 50;
    return this.db.db
      .select()
      .from(invocations)
      .where(
        and(
          filter.requestId !== undefined ? eq(invocations.requestId, filter.requestId) : undefined,
          filter.subject !== undefined ? eq(invocations.subject, filter.subject) : undefined,
        ),
      )
      .orderBy(desc(invocations.createdAt), desc(invocations.invocationId))
      .limit(limit);
  }

  async latestFor(requestId: string): Promise<InvocationRow | null> {
    const rows = await this.list({ requestId, limit: 1 });
    return rows[0] ?? null;
  }

  async exportPage(filter: { cursor?: string; requestId?: string; limit: number }) {
    let position: z.infer<typeof exportCursor> | undefined;
    if (filter.cursor) {
      try {
        const raw = Buffer.from(filter.cursor, 'base64url').toString('utf8');
        position = exportCursor.parse(JSON.parse(raw) as unknown);
      } catch {
        throw new DshError('BAD_REQUEST', 'Invalid audit export cursor');
      }
    }
    const rows = await this.db.db
      .select({
        data: invocations,
        cursorTime: sql<string>`to_char(${invocations.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(invocations)
      .where(
        and(
          filter.requestId === undefined ? undefined : eq(invocations.requestId, filter.requestId),
          position
            ? sql`(${invocations.createdAt}, ${invocations.invocationId}) < (${position[0]}::timestamptz, ${position[1]}::uuid)`
            : undefined,
        ),
      )
      .orderBy(desc(invocations.createdAt), desc(invocations.invocationId))
      .limit(filter.limit + 1);
    const page = rows.slice(0, filter.limit);
    const last = page.at(-1);
    return {
      items: page.map((row) => row.data),
      next:
        last && rows.length > filter.limit
          ? Buffer.from(JSON.stringify([last.cursorTime, last.data.invocationId])).toString(
              'base64url',
            )
          : undefined,
    };
  }
}

export function toErrorCode(value: unknown): ErrorCode {
  return typeof value === 'string' ? (value as ErrorCode) : 'INTERNAL_ERROR';
}

export function requireRow<T>(row: T | undefined, what: string): T {
  if (row === undefined) throw new DshError('INTERNAL_ERROR', `${what} was not found after write`);
  return row;
}
