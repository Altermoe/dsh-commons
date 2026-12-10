import { DshError, canonicalJson, sha256Hex, type ErrorBody } from '@dsh-commons/protocol';
import type { CommunityCommand, CommunityReceipt } from '@dsh-commons/protocol/community';
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service.js';
import { CommunityAuth, type CommunityOperatorCredentials, type Session } from './auth.js';
import { audit, forRoom, getRoom, type AuditTarget } from './resources.js';
import {
  applyRoom,
  authorizeCreate,
  authorizeRoom,
  reserveRoom,
  roomNeedsOperator,
  type Work,
} from './rooms.js';
import {
  applyPackage,
  applySpace,
  authorizePackage,
  authorizeSpace,
  spaceIsPersonal,
} from './spaces.js';
import { change, conflict, missing, one, type Queryable } from './store.js';
import { authorizeMessage, type MessageCommand } from './timeline.js';

export type Operation = {
  actor_id: string;
  id: string;
  session_id: string;
  operator_digest: string | null;
  fingerprint: string;
  command: CommunityCommand;
  context: Work | null;
  result_id: string;
  state: 'succeeded' | 'pending' | 'failed';
  error: ErrorBody['error'] | null;
  created_at: Date;
  lease_id: string | null;
  attempts: number;
};

@Injectable()
export class CommunityOperations {
  constructor(
    private readonly database: DbService,
    private readonly auth: CommunityAuth,
  ) {}

  async submit(
    command: CommunityCommand,
    operationId: string,
    accessToken: string | undefined,
    credentials: CommunityOperatorCredentials,
  ) {
    return change(this.database.db, async (tx) => {
      const session = await this.auth.session(tx, accessToken);
      const actor = session.account_id;
      const fingerprint = sha256Hex(canonicalJson(command));
      const existing = await this.get(tx, actor, operationId);
      if (existing && existing.fingerprint !== fingerprint) {
        throw conflict('operation ID was already used for different input');
      }
      const rootOperator = await this.authorize(tx, session, command, credentials, !!existing);
      if (existing) return this.receipt(existing);
      const result = await this.apply(tx, actor, operationId, command, rootOperator);
      const state = result.work ? 'pending' : 'succeeded';
      await tx.execute(sql`
        INSERT INTO community_operations
          (id, actor_id, session_id, operator_digest, fingerprint, command, queue_key, context, result_id, state)
        VALUES (${operationId}, ${actor}, ${session.id}, ${credentials.operatorDigest ?? null}, ${fingerprint},
          ${JSON.stringify(command)}::jsonb ${result.work ? sql`` : sql`- 'digest' - 'inviteDigest'`},
          ${result.work?.roomId ?? null}, ${JSON.stringify(result.work ?? null)}::jsonb, ${result.id}, ${state})
      `);
      if (result.work?.kind === 'deliver') {
        const mediaIds = new Set(result.work.drafts.flatMap((draft) => draft.mediaIds));
        for (const mediaId of mediaIds) {
          await tx.execute(sql`INSERT INTO community_pending_media (actor_id, operation_id, upload_id)
            VALUES (${actor}, ${operationId}, ${mediaId})`);
        }
      }
      if (result.target && !result.work)
        await audit(tx, actor, command.action, result.target, operationId);
      return this.receipt({ id: operationId, result_id: result.id, state, error: null });
    });
  }

  private async apply(
    tx: Queryable,
    actor: string,
    operationId: string,
    command: CommunityCommand,
    rootOperator: boolean,
  ): Promise<{ id: string; work?: Work; target?: AuditTarget }> {
    if (command.action === 'im.channel.create') return reserveRoom(tx, actor, command);
    if ('chatId' in command) {
      const room = await getRoom(tx, command.chatId, actor);
      const result = await applyRoom(tx, actor, room, command);
      return { ...result, ...(roomNeedsOperator(command) && { target: forRoom(room) }) };
    }
    if (command.action === 'im.community.create' || 'communityId' in command) {
      return { id: await applySpace(tx, actor, command, operationId, rootOperator) };
    }
    return { id: await applyPackage(tx, actor, command, operationId) };
  }

  private async authorize(
    tx: Queryable,
    session: Session,
    command: CommunityCommand,
    { operatorDigest, rootCredential }: CommunityOperatorCredentials,
    replay = true,
  ) {
    const actor = session.account_id;
    if (command.action === 'im.channel.create') {
      await this.auth.operator(tx, session, operatorDigest);
      await authorizeCreate(tx, actor, command, !replay);
    } else if ('chatId' in command) {
      if (roomNeedsOperator(command)) await this.auth.operator(tx, session, operatorDigest);
      const room = await getRoom(tx, command.chatId, actor);
      await authorizeRoom(tx, actor, room, command, replay);
      if (
        replay &&
        ['im.messages.send', 'im.messages.forward', 'im.messages.edit'].includes(command.action)
      ) {
        // Check source visibility on retries. Authorization to read a completed
        // operation survives a transition to an archived read-only room.
        await authorizeMessage(
          tx,
          actor,
          { ...room, state: 'active', package_state: 'active', space_package_state: null },
          command as MessageCommand,
        );
      }
    } else if (command.action === 'im.community.create' || 'communityId' in command) {
      const personal = spaceIsPersonal(command);
      if (!personal) await this.auth.operator(tx, session, operatorDigest);
      const rootOperator =
        !personal &&
        command.action !== 'im.community.create' &&
        command.action !== 'im.community.role' &&
        (await this.auth.rootOperator(tx, rootCredential));
      await authorizeSpace(tx, actor, command, rootOperator);
      return rootOperator;
    } else {
      await this.auth.operator(tx, session, operatorDigest);
      await authorizePackage(tx, actor, command);
    }
    return false;
  }

  async find(
    operationId: string,
    accessToken: string | undefined,
    credentials: CommunityOperatorCredentials,
  ) {
    return this.database.db.transaction(
      async (tx) => {
        const session = await this.auth.session(tx, accessToken);
        const operation = await this.get(tx, session.account_id, operationId);
        if (!operation) throw missing();
        await this.authorize(tx, session, operation.command, credentials);
        return this.receipt(operation);
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  private async get(tx: Queryable, actor: string, operationId: string) {
    return one<Operation>(
      tx,
      sql`SELECT * FROM community_operations WHERE actor_id = ${actor} AND id = ${operationId}`,
    );
  }

  private receipt(
    operation: Pick<Operation, 'id' | 'result_id' | 'state' | 'error'>,
  ): CommunityReceipt {
    if (operation.state === 'pending') return { state: 'pending', operationId: operation.id };
    if (operation.state === 'failed' && operation.error) {
      throw new DshError(operation.error.code, operation.error.message, operation.error.details);
    }
    return { ok: true, id: operation.result_id };
  }
}
