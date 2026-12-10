import { ImError } from '@dsh-commons/im-adapter';
import { DshError, sha256Hex } from '@dsh-commons/protocol';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service.js';
import { NodeSettingsService } from '../identity/node-settings.service.js';
import { CommunityAuth } from './auth.js';
import { CommunityMatrix } from './matrix.js';
import { CommunityMedia } from './media.js';
import { type Operation } from './operations.js';
import { audit, forRoom, getRoom, queueRedaction, type Room } from './resources.js';
import { pruneChatHistory } from './retention.js';
import {
  cancelRoomWork,
  confirmMember,
  roomNeedsOperator,
  validateRoomWork,
  type CreateRoom,
  type RoomCommand,
  type Work,
} from './rooms.js';
import { change, future, id, one, rows, type Queryable } from './store.js';
import { commitDeliveries, type Delivery, type Draft, type MessageCommand } from './timeline.js';

const LEASE_SECONDS = 125;
type Queued = Operation & {
  context: Work;
  command: CreateRoom | RoomCommand | MessageCommand;
  lease_id: string;
};
type Cleanup = {
  room_id: string;
  account_id: string;
  generation: string;
  matrix_id: string | null;
};
type Redaction = { room_id: string; event_id: string; matrix_id: string };

@Injectable()
export class CommunityWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CommunityWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private maintenanceAfter = 0;
  private chatPruneAfter = 0;

  constructor(
    private readonly database: DbService,
    private readonly auth: CommunityAuth,
    private readonly matrix: CommunityMatrix,
    private readonly media: CommunityMedia,
    private readonly settings: NodeSettingsService,
  ) {}

  private get db() {
    return this.database.db;
  }

  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      this.running ??= this.tick()
        .catch(() => {
          this.logger.warn('community synchronization tick failed');
        })
        .finally(() => {
          this.running = undefined;
        });
    }, 350);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }

  private async tick() {
    await this.matrix.project();
    const next = await this.claim();
    if (next) await this.dispatch(next);
    await this.remove();
    await this.redact();
    if (Date.now() >= this.chatPruneAfter) {
      this.chatPruneAfter = Date.now() + 60_000;
      if (await pruneChatHistory(this.db, this.settings)) this.chatPruneAfter = Date.now() + 1_000;
    }
    if (Date.now() >= this.maintenanceAfter) {
      this.maintenanceAfter = Date.now() + 60_000;
      await this.auth.prune();
      await this.media.prune();
    }
  }

  private async claim() {
    if (
      !(await one(
        this.db,
        sql`SELECT 1 FROM community_operations WHERE state = 'pending' AND available_at <= now() LIMIT 1`,
      ))
    )
      return;
    return change(this.db, async (tx) => {
      const next = await one<Queued>(
        tx,
        sql`SELECT * FROM community_operations o
        WHERE state = 'pending' AND available_at <= now() AND (leased_until IS NULL OR leased_until <= now())
          AND NOT EXISTS (SELECT 1 FROM community_operations prior
            WHERE prior.queue_key = o.queue_key AND prior.state = 'pending' AND prior.seq < o.seq)
          AND NOT EXISTS (SELECT 1 FROM community_matrix_cleanup c WHERE c.room_id = o.queue_key AND c.running_until > now())
        ORDER BY seq LIMIT 1`,
      );
      if (!next) return undefined;
      next.lease_id = id();
      next.attempts += 1;
      await tx.execute(sql`UPDATE community_operations SET lease_id = ${next.lease_id}, leased_until = ${future(LEASE_SECONDS)},
        attempts = ${next.attempts} WHERE actor_id = ${next.actor_id} AND id = ${next.id}`);
      return next;
    });
  }

  private async validate(operation: Queued) {
    return change(this.db, async (tx) => {
      if (!(await this.owns(tx, operation)))
        throw new DshError('IM_CONFLICT', 'operation lease changed');
      const session = await this.auth.sessionById(tx, operation.session_id);
      if (!session)
        throw new DshError(
          'IM_COMMUNITY_SIGN_IN_REQUIRED',
          'submitting device session is unavailable',
        );
      if (
        operation.command.action === 'im.channel.create' ||
        roomNeedsOperator(operation.command)
      ) {
        await this.auth.operator(tx, session, operation.operator_digest);
      }
      return validateRoomWork(
        tx,
        operation.actor_id,
        operation.command,
        operation.context,
        operation.created_at,
      );
    });
  }

  private async owns(tx: Queryable, operation: Queued) {
    return one(
      tx,
      sql`SELECT 1 FROM community_operations WHERE actor_id = ${operation.actor_id} AND id = ${operation.id}
      AND state = 'pending' AND lease_id = ${operation.lease_id}`,
    );
  }

  private async dispatch(operation: Queued) {
    try {
      const room = await this.validate(operation);
      const deliveries = await this.execute(operation, room);
      await this.complete(operation, deliveries);
    } catch (error) {
      if (error instanceof DshError) {
        await this.fail(operation, error);
        return;
      }
      if (error instanceof ImError && error.code === 'unsupported') {
        await this.fail(
          operation,
          new DshError('IM_FEATURE_UNAVAILABLE', 'Matrix room binding could not be verified'),
        );
        return;
      }
      const wait = Math.min(60, 2 ** Math.min(operation.attempts - 1, 6));
      await this.db
        .execute(sql`UPDATE community_operations SET lease_id = NULL, leased_until = NULL, available_at = ${future(wait)}
        WHERE actor_id = ${operation.actor_id} AND id = ${operation.id} AND lease_id = ${operation.lease_id}`);
      this.logger.warn(`operation ${operation.id} awaiting Matrix reconciliation`);
    }
  }

  private async execute(operation: Queued, room: Room): Promise<Delivery[]> {
    const work = operation.context;
    const port = this.matrix.rooms;
    if (work.kind === 'create') {
      const matrixId = await port.create({
        roomId: room.id,
        title: room.title,
        kind: room.kind,
        operationId: this.transactionId(operation, 0),
      });
      await change(this.db, async (tx) => {
        if (await this.owns(tx, operation)) {
          await tx.execute(
            sql`UPDATE community_rooms SET matrix_id = ${matrixId} WHERE id = ${room.id} AND state = 'pending'`,
          );
        }
      });
      await this.validate(operation);
      await port.join(matrixId, operation.actor_id);
      return [];
    }
    if (!room.matrix_id) throw new DshError('IM_CONFLICT', 'room has no Matrix binding');
    if (work.kind === 'join') await port.join(room.matrix_id, work.userId);
    if (work.kind === 'update' && operation.command.action === 'im.channel.update') {
      await port.update(room.matrix_id, room.id, operation.command.title, operation.command.kind);
    }
    if (work.kind !== 'deliver') return [];
    const deliveries: Delivery[] = [];
    for (const [index, draft] of work.drafts.entries()) {
      if (index > 0) await this.validate(operation);
      const eventId = await this.deliver(operation, room, room.matrix_id, draft, index);
      deliveries.push({ draft, eventId });
    }
    return deliveries;
  }

  private transactionId(operation: Queued, index: number) {
    return sha256Hex(`${operation.actor_id}/${operation.id}/${index}`);
  }

  private async deliver(
    operation: Queued,
    room: Room,
    matrixId: string,
    draft: Draft,
    index: number,
  ) {
    const transactionId = this.transactionId(operation, index);
    const sender = draft.announcement
      ? this.matrix.rooms.announcerId(room.id)
      : this.matrix.rooms.accountId(operation.actor_id);
    await this.db
      .execute(sql`INSERT INTO community_matrix_sends (transaction_id, room_id, actor_id, operation_id, sender)
      VALUES (${transactionId}, ${room.id}, ${operation.actor_id}, ${operation.id}, ${sender}) ON CONFLICT DO NOTHING`);
    const recorded = await one<{ event_id: string | null }>(
      this.db,
      sql`SELECT event_id FROM community_matrix_sends
      WHERE transaction_id = ${transactionId}`,
    );
    if (recorded?.event_id) return recorded.event_id;
    const eventId = await this.matrix.rooms.send({
      matrixId,
      roomId: room.id,
      accountId: operation.actor_id,
      transactionId,
      text: draft.text,
      announcement: draft.announcement,
      mediaIds: draft.mediaIds,
      replyEventId: draft.reply?.eventId,
      editEventId: draft.edit?.eventId,
    });
    await this.db.execute(sql`UPDATE community_matrix_sends SET event_id = ${eventId}
      WHERE transaction_id = ${transactionId} AND event_id IS NULL`);
    return eventId;
  }

  private async complete(operation: Queued, deliveries: Delivery[]) {
    await change(this.db, async (tx) => {
      if (!(await this.owns(tx, operation))) return;
      const work = operation.context;
      const actor = operation.actor_id;
      const room = await getRoom(tx, work.roomId, actor);
      if (work.kind === 'create') {
        if (room.reservation !== work.reservation || room.encrypted || room.state !== 'pending') {
          await this.reject(
            tx,
            operation,
            new DshError('IM_CONFLICT', 'room reservation was withdrawn'),
          );
          return;
        }
        await tx.execute(sql`UPDATE community_rooms SET state = 'active' WHERE id = ${room.id}`);
        await confirmMember(tx, room.id, actor, work.reservation);
      } else if (work.kind === 'join') {
        if (!(await confirmMember(tx, room.id, work.userId, work.reservation))) {
          await this.reject(
            tx,
            operation,
            new DshError('IM_CONFLICT', 'membership reservation was withdrawn'),
          );
          return;
        }
      } else if (
        work.kind === 'update' &&
        operation.command.action === 'im.channel.update' &&
        room.state !== 'deleted'
      ) {
        const cmd = operation.command;
        await tx.execute(sql`UPDATE community_rooms SET title = ${cmd.title}, description = ${cmd.description},
          color = ${cmd.color}, kind = ${cmd.kind}, version = version + 1 WHERE id = ${room.id}`);
      } else if (work.kind === 'deliver') {
        await commitDeliveries(tx, room, actor, operation.created_at, deliveries);
      }
      if (
        operation.command.action === 'im.channel.create' ||
        roomNeedsOperator(operation.command)
      ) {
        await audit(tx, actor, operation.command.action, forRoom(room), operation.id);
      }
      await tx.execute(sql`UPDATE community_operations SET state = 'succeeded', lease_id = NULL,
        leased_until = NULL, context = NULL, command = command - 'text' - 'poll'
        WHERE actor_id = ${actor} AND id = ${operation.id}`);
      await tx.execute(
        sql`DELETE FROM community_pending_media WHERE actor_id = ${actor} AND operation_id = ${operation.id}`,
      );
    });
  }

  private async fail(operation: Queued, error: DshError) {
    await change(this.db, async (tx) => {
      if (await this.owns(tx, operation)) await this.reject(tx, operation, error);
    });
  }

  private async reject(tx: Queryable, operation: Queued, error: DshError) {
    await cancelRoomWork(tx, operation.context, operation.actor_id);
    const confirmed = await rows<{ room_id: string; event_id: string | null }>(
      tx,
      sql`UPDATE community_matrix_sends
      SET canceled = true WHERE actor_id = ${operation.actor_id} AND operation_id = ${operation.id} RETURNING room_id, event_id`,
    );
    for (const item of confirmed)
      if (item.event_id) await queueRedaction(tx, item.room_id, item.event_id);
    await tx.execute(sql`UPDATE community_operations SET state = 'failed', lease_id = NULL, leased_until = NULL,
      context = NULL, command = command - 'text' - 'poll', error = ${JSON.stringify(error.toBody().error)}::jsonb
      WHERE actor_id = ${operation.actor_id} AND id = ${operation.id}`);
    await tx.execute(sql`DELETE FROM community_pending_media WHERE actor_id = ${operation.actor_id}
      AND operation_id = ${operation.id}`);
  }

  private async remove() {
    if (
      !(await one(
        this.db,
        sql`SELECT 1 FROM community_matrix_cleanup WHERE run_after <= now() LIMIT 1`,
      ))
    )
      return;
    const item = await change(this.db, async (tx) => {
      const next = await one<Cleanup>(
        tx,
        sql`SELECT c.*, r.matrix_id FROM community_matrix_cleanup c
        JOIN community_rooms r ON r.id = c.room_id WHERE c.run_after <= now()
          AND (c.running_until IS NULL OR c.running_until <= now())
          AND NOT EXISTS (SELECT 1 FROM community_operations o WHERE queue_key = c.room_id
            AND state = 'pending' AND leased_until > now())
        ORDER BY c.run_after LIMIT 1`,
      );
      if (!next) return undefined;
      await tx.execute(sql`UPDATE community_matrix_cleanup SET running_until = ${future(30)}
        WHERE room_id = ${next.room_id} AND account_id = ${next.account_id}`);
      return next;
    });
    if (!item) return;
    let retry = false;
    try {
      if (item.matrix_id) await this.matrix.rooms.remove(item.matrix_id, item.account_id);
    } catch {
      retry = true;
    }
    await change(this.db, async (tx) => {
      if (!retry)
        await tx.execute(sql`DELETE FROM community_matrix_cleanup WHERE room_id = ${item.room_id}
        AND account_id = ${item.account_id} AND generation = ${item.generation}`);
      await tx.execute(sql`UPDATE community_matrix_cleanup SET running_until = NULL,
        run_after = CASE WHEN generation = ${item.generation} THEN ${future(5)} ELSE run_after END
        WHERE room_id = ${item.room_id} AND account_id = ${item.account_id}`);
    });
  }

  private async redact() {
    const item = await one<Redaction>(
      this.db,
      sql`SELECT c.*, r.matrix_id FROM community_redactions c
      JOIN community_rooms r ON r.id = c.room_id WHERE c.run_after <= now() AND r.matrix_id IS NOT NULL
      ORDER BY c.run_after LIMIT 1`,
    );
    if (!item) return;
    try {
      await this.matrix.rooms.redact(
        item.matrix_id,
        item.event_id,
        sha256Hex(`redact:${item.event_id}`),
      );
      await this.db.execute(
        sql`DELETE FROM community_redactions WHERE event_id = ${item.event_id}`,
      );
    } catch {
      await this.db.execute(
        sql`UPDATE community_redactions SET run_after = ${future(10)} WHERE event_id = ${item.event_id}`,
      );
    }
  }
}
