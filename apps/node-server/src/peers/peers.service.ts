import {
  DshError,
  ed25519PublicJwkSchema,
  nodeIdFromPublicKey,
  nodeIdSchema,
} from '@dsh-commons/protocol';
import { Injectable } from '@nestjs/common';
import { desc, eq, isNull } from 'drizzle-orm';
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
});

export type CreatePeerInput = z.output<typeof createPeerSchema>;
export type TrustLevel = z.output<typeof trustLevelSchema>;

@Injectable()
export class PeersService {
  constructor(private readonly db: DbService) {}

  /**
   * Trust is explicit. The nodeId must be the fingerprint of the supplied key,
   * so an operator cannot accidentally trust a key under someone else's id.
   */
  async upsert(input: CreatePeerInput): Promise<PeerRow> {
    const derived = nodeIdFromPublicKey(input.publicKeyJwk);
    if (derived !== input.nodeId) {
      throw new DshError('BAD_REQUEST', 'nodeId does not match the supplied public key', {
        expectedNodeId: derived,
      });
    }
    const rows = await this.db.db
      .insert(peers)
      .values({
        nodeId: input.nodeId,
        name: input.name,
        endpoint: input.endpoint.replace(/\/+$/, ''),
        publicKey: input.publicKeyJwk as unknown as Record<string, unknown>,
        trustLevel: input.trustLevel,
      })
      .onConflictDoUpdate({
        target: peers.nodeId,
        set: {
          name: input.name,
          endpoint: input.endpoint.replace(/\/+$/, ''),
          publicKey: input.publicKeyJwk as unknown as Record<string, unknown>,
          trustLevel: input.trustLevel,
          revokedAt: null,
        },
      })
      .returning();
    const row = rows[0];
    if (!row) throw new DshError('INTERNAL_ERROR', 'peer upsert returned no row');
    return row;
  }

  async findActive(nodeId: string): Promise<PeerRow | null> {
    const rows = await this.db.db.select().from(peers).where(eq(peers.nodeId, nodeId)).limit(1);
    const row = rows[0];
    if (!row) return null;
    if (row.revokedAt !== null) return null;
    return row;
  }

  async list(includeRevoked = false): Promise<PeerRow[]> {
    const query = this.db.db.select().from(peers).orderBy(desc(peers.createdAt));
    if (includeRevoked) return query;
    return this.db.db
      .select()
      .from(peers)
      .where(isNull(peers.revokedAt))
      .orderBy(desc(peers.createdAt));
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
