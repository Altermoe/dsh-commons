import { MatrixCommunityRooms } from '@dsh-commons/im-adapter';
import { DshError, constantTimeEqual } from '@dsh-commons/protocol';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { APP_CONFIG } from '../common/tokens.js';
import type { AppConfig } from '../config/env.js';
import { DbService } from '../db/db.service.js';
import { IdentityService } from '../identity/identity.service.js';
import { queueRedaction, revokeRoomMembers } from './resources.js';
import { change, one, rows, type Queryable } from './store.js';

const eventSchema = z.object({
  event_id: z.string().min(1).max(512),
  room_id: z.string().min(1).max(512),
  type: z.string().max(128),
  sender: z.string().max(512),
  state_key: z.string().max(512).optional(),
  redacts: z.string().max(512).optional(),
  origin_server_ts: z.number().int().nonnegative().max(8_640_000_000_000_000),
  content: z.object({
    membership: z.string().max(32).optional(),
    redacts: z.string().max(512).optional(),
    'org.dsh.commons.transaction': z.string().max(128).optional(),
  }),
});
export const matrixBatchSchema = z.object({ events: z.array(eventSchema).max(1_000) });
export type MatrixBatch = z.infer<typeof matrixBatchSchema>;
type ProjectedEvent = {
  type: string;
  sender: string;
  member?: string;
  timestamp: number;
  membership?: string;
  redacts?: string;
  transaction?: string;
};

@Injectable()
export class CommunityMatrix {
  private adapter?: MatrixCommunityRooms;

  constructor(
    private readonly database: DbService,
    private readonly identity: IdentityService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  get rooms() {
    this.adapter ??= new MatrixCommunityRooms({
      ...this.config.community!.matrix,
      nodeId: this.identity.nodeId,
    });
    return this.adapter;
  }

  verifyToken(token?: string) {
    const secret = this.config.community!.matrix.hsToken;
    if (!token || !constantTimeEqual(Buffer.from(token), Buffer.from(secret))) {
      throw new DshError('UNAUTHENTICATED', 'homeserver authentication failed');
    }
  }

  async receive(batchId: string, batch: MatrixBatch) {
    return change(this.database.db, async (tx) => {
      const fresh = await one(
        tx,
        sql`INSERT INTO community_matrix_batches (id) VALUES (${batchId})
        ON CONFLICT DO NOTHING RETURNING id`,
      );
      if (!fresh) return {};
      for (const event of batch.events) {
        if (
          !['m.room.member', 'm.room.encryption', 'm.room.redaction', 'm.room.message'].includes(
            event.type,
          )
        )
          continue;
        const transaction = event.content['org.dsh.commons.transaction'];
        if (event.type === 'm.room.message' && !transaction) continue;
        const data: ProjectedEvent = {
          type: event.type,
          sender: event.sender,
          member: event.state_key,
          timestamp: event.origin_server_ts,
          membership: event.content.membership,
          redacts:
            event.type === 'm.room.redaction'
              ? (event.content.redacts ?? event.redacts)
              : undefined,
          transaction,
        };
        await tx.execute(sql`INSERT INTO community_matrix_events (id, room_id, event)
          VALUES (${event.event_id}, ${event.room_id}, ${JSON.stringify(data)}::jsonb) ON CONFLICT (id) DO NOTHING`);
      }
      return {};
    });
  }

  async project() {
    // Do not take the shared write lock when the inbox is empty.
    const db = this.database.db;
    if (
      !(await one(
        db,
        sql`SELECT 1 FROM community_matrix_events WHERE processed_at IS NULL LIMIT 1`,
      ))
    )
      return;
    await change(db, async (tx) => {
      const events = await rows<{ id: string; room_id: string; event: ProjectedEvent }>(
        tx,
        sql`
        SELECT id, room_id, event FROM community_matrix_events WHERE processed_at IS NULL ORDER BY seq LIMIT 50
      `,
      );
      for (const entry of events) {
        const room = await one<{ id: string }>(
          tx,
          sql`SELECT id FROM community_rooms WHERE matrix_id = ${entry.room_id}`,
        );
        if (room) await this.projectEvent(tx, room.id, entry.id, entry.event);
        await tx.execute(
          sql`UPDATE community_matrix_events SET processed_at = now() WHERE id = ${entry.id}`,
        );
      }
    });
  }

  private async projectEvent(
    tx: Queryable,
    roomId: string,
    eventId: string,
    event: ProjectedEvent,
  ) {
    if (event.type === 'm.room.encryption') {
      await tx.execute(sql`UPDATE community_rooms SET encrypted = true WHERE id = ${roomId}`);
      await revokeRoomMembers(tx, sql`r.id = ${roomId}`);
    }
    if (event.redacts) {
      const removed = await one<{ id: string }>(
        tx,
        sql`UPDATE community_messages SET deleted_at = COALESCE(deleted_at, now())
        WHERE matrix_event_id = ${event.redacts} AND room_id = ${roomId} RETURNING id`,
      );
      if (removed)
        await tx.execute(
          sql`UPDATE community_rooms SET pinned_id = NULL WHERE id = ${roomId} AND pinned_id = ${removed.id}`,
        );
    }
    if (
      event.type === 'm.room.member' &&
      event.member &&
      ['leave', 'ban'].includes(event.membership ?? '')
    ) {
      const prefix = `@${this.config.community!.matrix.namespace}_u_`;
      const suffix = `:${this.config.community!.matrix.serverName}`;
      const mxid = event.member;
      if (mxid.startsWith(prefix) && mxid.endsWith(suffix)) {
        const localpart = mxid.slice(prefix.length, -suffix.length);
        if (/^[a-f0-9]{32}$/.test(localpart)) {
          await tx.execute(sql`UPDATE community_room_members SET state = 'left'
            WHERE room_id = ${roomId} AND account_id = ${localpart}::uuid AND state = 'active'
              AND joined_at < ${new Date(event.timestamp)}`);
        }
      }
    }
    if (event.type === 'm.room.message' && event.transaction) {
      const previous = await one<{ canceled: boolean }>(
        tx,
        sql`UPDATE community_matrix_sends
        SET event_id = ${eventId} WHERE transaction_id = ${event.transaction} AND room_id = ${roomId}
          AND sender = ${event.sender} AND (event_id IS NULL OR event_id = ${eventId}) RETURNING canceled`,
      );
      if (previous?.canceled) await queueRedaction(tx, roomId, eventId);
    }
  }
}
