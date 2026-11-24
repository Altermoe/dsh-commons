import { randomUUID } from 'node:crypto';
import { DshError, type ErrorCode } from '@dsh-commons/protocol';
import { Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { DbService } from '../db/db.service.js';
import { grants, type GrantRow } from '../db/schema.js';
import {
  decide,
  type AuthorizationDecision,
  type AuthorizationRequest,
  type GrantRecord,
} from './decision.js';

export interface CreateGrantInput {
  subject: string;
  capabilityId: string;
  scopes: string[];
  expiresAt?: string;
}

@Injectable()
export class GrantsService {
  constructor(private readonly db: DbService) {}

  async create(input: CreateGrantInput): Promise<GrantRow> {
    const grantId = randomUUID();
    const expiresAt = input.expiresAt === undefined ? null : new Date(input.expiresAt);
    if (expiresAt !== null && Number.isNaN(expiresAt.getTime())) {
      throw new DshError('BAD_REQUEST', 'expiresAt must be an ISO timestamp');
    }
    const inserted = await this.db.db
      .insert(grants)
      .values({
        grantId,
        subject: input.subject,
        capabilityId: input.capabilityId,
        scopes: [...new Set(input.scopes)],
        expiresAt,
      })
      .returning();
    const row = inserted[0];
    if (!row) throw new DshError('INTERNAL_ERROR', 'grant insert returned no row');
    return row;
  }

  async revoke(grantId: string): Promise<GrantRow> {
    const existing = await this.find(grantId);
    if (!existing) throw new DshError('NOT_FOUND', `grant ${grantId} does not exist`);
    if (existing.revokedAt !== null) return existing;
    const updated = await this.db.db
      .update(grants)
      .set({ revokedAt: new Date() })
      .where(eq(grants.grantId, grantId))
      .returning();
    const row = updated[0];
    if (!row) throw new DshError('INTERNAL_ERROR', 'grant revoke returned no row');
    return row;
  }

  async find(grantId: string): Promise<GrantRow | null> {
    const rows = await this.db.db.select().from(grants).where(eq(grants.grantId, grantId)).limit(1);
    return rows[0] ?? null;
  }

  async list(limit = 50): Promise<GrantRow[]> {
    return this.db.db.select().from(grants).orderBy(desc(grants.issuedAt)).limit(limit);
  }

  async listForSubject(subject: string, limit: number): Promise<GrantRow[]> {
    return this.db.db
      .select()
      .from(grants)
      .where(eq(grants.subject, subject))
      .orderBy(desc(grants.issuedAt), desc(grants.grantId))
      .limit(limit);
  }

  /** All grants for the pair, including revoked and expired ones, so the pure
   * decision function can report the precise denial reason. */
  async listFor(subject: string, capabilityId: string): Promise<GrantRow[]> {
    return this.db.db
      .select()
      .from(grants)
      .where(and(eq(grants.subject, subject), eq(grants.capabilityId, capabilityId)));
  }

  async authorize(request: AuthorizationRequest): Promise<AuthorizationDecision> {
    const rows = await this.listFor(request.subject, request.capabilityId);
    return decide(rows.map(toRecord), request);
  }
}

export function toRecord(row: GrantRow): GrantRecord {
  return {
    grantId: row.grantId,
    subject: row.subject,
    capabilityId: row.capabilityId,
    scopes: row.scopes,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
  };
}

export function assertDecision(
  decision: AuthorizationDecision,
): asserts decision is { allowed: true; grantId: string } {
  if (!decision.allowed) {
    throw new DshError(decision.code as ErrorCode, decision.reason, {
      missingScopes: decision.missingScopes,
    });
  }
}
