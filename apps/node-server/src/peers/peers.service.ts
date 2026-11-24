import {
  DshError,
  ed25519PublicJwkSchema,
  nodeIdFromPublicKey,
  nodeIdSchema,
} from '@dsh-commons/protocol';
import { Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { DbService } from '../db/db.service.js';
import { peers, type PeerRow } from '../db/schema.js';

export const trustLevelSchema = z.enum(['catalog', 'invoke']);

export const createPeerSchema = z.object({
  nodeId: nodeIdSchema,
  name: z.string().min(1).max(120),
  endpoint: z.url(),
  publicKeyJwk: ed25519PublicJwkSchema,
  trustLevel: trustLevelSchema,
  validUntil: z.iso.datetime().nullable().optional(),
});

export const rolloverSchema = z.object({
  replacement: createPeerSchema.omit({ validUntil: true }),
  oldValidUntil: z.iso.datetime(),
});
export type CreatePeerInput = z.output<typeof createPeerSchema>;
export type TrustLevel = z.output<typeof trustLevelSchema>;

const active = and(
  isNull(peers.revokedAt),
  sql`(${peers.validUntil} IS NULL OR ${peers.validUntil} > now())`,
);

function peerValues(input: CreatePeerInput) {
  const derived = nodeIdFromPublicKey(input.publicKeyJwk);
  if (derived !== input.nodeId) {
    throw new DshError('BAD_REQUEST', 'nodeId does not match the supplied public key', {
      expectedNodeId: derived,
    });
  }
  return {
    nodeId: input.nodeId,
    name: input.name,
    endpoint: input.endpoint.replace(/\/+$/, ''),
    publicKey: input.publicKeyJwk as unknown as Record<string, unknown>,
    trustLevel: input.trustLevel,
    ...(input.validUntil !== undefined
      ? { validUntil: input.validUntil === null ? null : new Date(input.validUntil) }
      : {}),
  };
}

@Injectable()
export class PeersService {
  constructor(private readonly db: DbService) {}

  /**
   * Trust is explicit. The nodeId must be the fingerprint of the supplied key,
   * so an operator cannot accidentally trust a key under someone else's id.
   */
  async upsert(input: CreatePeerInput): Promise<PeerRow> {
    const { nodeId, ...values } = peerValues(input);
    const rows = await this.db.db
      .insert(peers)
      .values({ nodeId, ...values })
      .onConflictDoUpdate({
        target: peers.nodeId,
        set: {
          ...values,
          revokedAt: null,
        },
      })
      .returning();
    const row = rows[0];
    if (!row) throw new DshError('INTERNAL_ERROR', 'peer upsert returned no row');
    return row;
  }

  async findActive(nodeId: string): Promise<PeerRow | null> {
    const rows = await this.db.db
      .select()
      .from(peers)
      .where(and(eq(peers.nodeId, nodeId), active))
      .limit(1);
    return rows[0] ?? null;
  }

  async rollover(oldId: string, input: z.infer<typeof rolloverSchema>) {
    const values = peerValues(input.replacement);
    const validUntil = new Date(input.oldValidUntil);
    const now = Date.now();
    if (
      values.nodeId === oldId ||
      validUntil.getTime() <= now ||
      validUntil.getTime() - now > 30 * 86_400_000
    ) {
      throw new DshError('BAD_REQUEST', 'Use a replacement key and an overlap of at most 30 days');
    }
    return this.db.db.transaction(async (tx) => {
      const [old] = await tx
        .select()
        .from(peers)
        .where(and(eq(peers.nodeId, oldId), active))
        .for('update');
      if (!old) throw new DshError('NOT_FOUND', 'The retiring peer is unavailable');
      if (old.validUntil && validUntil > old.validUntil) {
        throw new DshError(
          'IDEMPOTENCY_CONFLICT',
          'A rollover cannot extend the current key expiry',
        );
      }
      const [replacement] = await tx.insert(peers).values(values).onConflictDoNothing().returning();
      if (!replacement)
        throw new DshError('IDEMPOTENCY_CONFLICT', 'The replacement key is already configured');
      await tx.update(peers).set({ validUntil }).where(eq(peers.nodeId, oldId));
      return { retired: { nodeId: oldId, validUntil }, replacement };
    });
  }

  async list(includeRevoked = false): Promise<PeerRow[]> {
    const query = this.db.db.select().from(peers).orderBy(desc(peers.createdAt));
    if (includeRevoked) return query;
    return this.db.db.select().from(peers).where(active).orderBy(desc(peers.createdAt));
  }

  async revoke(nodeId: string): Promise<PeerRow> {
    const rows = await this.db.db
      .update(peers)
      .set({ revokedAt: new Date() })
      .where(eq(peers.nodeId, nodeId))
      .returning();
    const row = rows[0];
    if (!row) throw new DshError('NOT_FOUND', `peer ${nodeId} is not configured`);
    return row;
  }
}
