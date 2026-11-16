import { DshError } from '@dsh-commons/protocol';
import { Injectable } from '@nestjs/common';
import { and, eq, lt } from 'drizzle-orm';
import { DbService, isUniqueViolation } from '../db/db.service.js';
import { seenNonces } from '../db/schema.js';

export interface NonceClaim {
  issuer: string;
  nonce: string;
  requestId: string;
  expiresAt: Date;
}

/**
 * Replay protection. The `(issuer, nonce)` primary key is the authority: two
 * concurrent requests carrying the same nonce race on the insert and exactly
 * one wins.
 */
@Injectable()
export class NonceService {
  constructor(private readonly db: DbService) {}

  async consume(claim: NonceClaim): Promise<void> {
    try {
      await this.db.db.insert(seenNonces).values({
        issuer: claim.issuer,
        nonce: claim.nonce,
        requestId: claim.requestId,
        expiresAt: claim.expiresAt,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new DshError('REPLAY_DETECTED', 'this nonce has already been used');
      }
      throw error;
    }
  }

  async hasSeen(issuer: string, nonce: string): Promise<boolean> {
    const rows = await this.db.db
      .select({ nonce: seenNonces.nonce })
      .from(seenNonces)
      .where(and(eq(seenNonces.issuer, issuer), eq(seenNonces.nonce, nonce)))
      .limit(1);
    return rows.length > 0;
  }

  async purgeExpired(now: Date): Promise<void> {
    await this.db.db.delete(seenNonces).where(lt(seenNonces.expiresAt, now));
  }
}
