import { DshError, type ErrorCode, type JsonValue } from '@dsh-commons/protocol';
import { Injectable, Logger } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { DbService } from '../db/db.service.js';
import { invocations, type InvocationRow } from '../db/schema.js';

export type AuditDecision = 'allowed' | 'denied';
export type AuditOutcome = 'succeeded' | 'failed' | 'timed_out' | 'rejected';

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

  async list(filter: { requestId?: string; limit?: number } = {}): Promise<InvocationRow[]> {
    const limit = filter.limit ?? 50;
    if (filter.requestId !== undefined) {
      return this.db.db
        .select()
        .from(invocations)
        .where(eq(invocations.requestId, filter.requestId))
        .orderBy(desc(invocations.createdAt))
        .limit(limit);
    }
    return this.db.db.select().from(invocations).orderBy(desc(invocations.createdAt)).limit(limit);
  }

  async latestFor(requestId: string): Promise<InvocationRow | null> {
    const rows = await this.list({ requestId, limit: 1 });
    return rows[0] ?? null;
  }
}

export function toErrorCode(value: unknown): ErrorCode {
  return typeof value === 'string' ? (value as ErrorCode) : 'INTERNAL_ERROR';
}

export function requireRow<T>(row: T | undefined, what: string): T {
  if (row === undefined) throw new DshError('INTERNAL_ERROR', `${what} was not found after write`);
  return row;
}
