import { DshError } from '@dsh-commons/protocol';
import type { CommunityCommand, CommunityPoll } from '@dsh-commons/protocol/community';
import { sql } from 'drizzle-orm';
import {
  checkVersion,
  getRoom,
  getVisibleMessages,
  queueRedaction,
  readRoom,
  tail,
  visibleMessages,
  writable,
  type Message,
  type Room,
} from './resources.js';
import { forbidden, future, id, missing, one, rows, time, type Queryable } from './store.js';
import { react, savePoll, vote } from './interactions.js';

export type MessageCommand = Extract<
  CommunityCommand,
  { action: `im.messages.${string}` | 'im.personal.update' }
>;
export type Draft = {
  id: string;
  text: string;
  mediaIds: string[];
  announcement?: boolean;
  forwarded?: boolean;
  reply?: { id: string; eventId: string };
  poll?: CommunityPoll;
  edit?: { id: string; eventId: string };
};
export type Delivery = { draft: Draft; eventId: string };

export function canSend(room: Room) {
  readRoom(room);
  writable(room);
  if (room.kind === 'channel') throw forbidden();
}

export async function authorizeMessage(
  tx: Queryable,
  actor: string,
  room: Room,
  command: MessageCommand,
) {
  readRoom(room);
  switch (command.action) {
    case 'im.messages.send':
    case 'im.messages.forward':
    case 'im.messages.edit':
    case 'im.messages.poll':
      canSend(room);
      break;
    case 'im.messages.announce':
      writable(room);
      if (room.kind !== 'channel') throw forbidden();
      break;
  }
  if (command.action === 'im.messages.send' && command.replyToId) {
    await getVisibleMessages(tx, room, actor, [command.replyToId]);
  }
  if (command.action === 'im.messages.forward') {
    const source = await getRoom(tx, command.fromChatId, actor);
    readRoom(source);
    return getVisibleMessages(tx, source, actor, command.messageIds);
  }
  if (command.action === 'im.messages.edit') {
    const [target] = await getVisibleMessages(tx, room, actor, [command.messageId]);
    if (
      !target ||
      target.author_id !== actor ||
      target.announcement ||
      target.forwarded ||
      (await one(
        tx,
        sql`SELECT 1 FROM community_message_media WHERE message_id = ${target.id}
        UNION ALL SELECT 1 FROM community_polls WHERE message_id = ${target.id} LIMIT 1`,
      ))
    )
      throw forbidden();
    return [target];
  }
  return [];
}

export async function prepareMessages(
  tx: Queryable,
  actor: string,
  room: Room,
  command: MessageCommand,
  sources: Message[],
) {
  switch (command.action) {
    case 'im.messages.poll':
      await reserveSend(tx, room, actor);
      return [
        {
          id: id(),
          text: [
            command.poll.question,
            ...command.poll.options.map((option, index) => `${index + 1}. ${option}`),
          ].join('\n'),
          mediaIds: [],
          poll: command.poll,
        },
      ] satisfies Draft[];
    case 'im.messages.send': {
      await reserveSend(tx, room, actor);
      const text = await writeText(tx, room, actor, command.mediaIds, command.text);
      const [reply] = command.replyToId
        ? await getVisibleMessages(tx, room, actor, [command.replyToId])
        : [];
      return [
        {
          id: id(),
          text,
          mediaIds: command.mediaIds,
          reply: reply && { id: reply.id, eventId: reply.matrix_event_id },
        },
      ] satisfies Draft[];
    }
    case 'im.messages.announce': {
      const text = await writeText(tx, room, actor, command.mediaIds, command.text);
      return [{ id: id(), text, mediaIds: command.mediaIds, announcement: true }] satisfies Draft[];
    }
    case 'im.messages.forward': {
      await reserveSend(tx, room, actor);
      const items = await Promise.all(
        sources.map(async (message) => ({
          id: id(),
          text: message.text,
          mediaIds: await attachments(tx, message.id),
          forwarded: true,
        })),
      );
      return items satisfies Draft[];
    }
    case 'im.messages.edit': {
      const target = sources[0]!;
      return [
        {
          id: target.id,
          text: command.text,
          mediaIds: [],
          edit: { id: target.id, eventId: target.matrix_event_id },
        },
      ] satisfies Draft[];
    }
    default:
      return undefined;
  }
}

async function writeText(
  tx: Queryable,
  room: Room,
  actor: string,
  mediaIds: string[],
  text?: string,
) {
  const uploads = mediaIds.length
    ? await rows<{ id: string; name: string }>(
        tx,
        sql`
    SELECT u.id, u.name FROM community_uploads u WHERE u.id IN (${sql.join(mediaIds, sql`,`)})
      AND u.room_id = ${room.id} AND u.owner_id = ${actor} AND u.completed_at IS NOT NULL
      AND u.expires_at > now() AND NOT u.deleting ORDER BY u.id
  `,
      )
    : [];
  if (uploads.length !== mediaIds.length) throw missing();
  if (!text && !uploads.length)
    throw new DshError('IM_INVALID_INPUT', 'provide text or completed attachments');
  if (uploads.length) {
    await tx.execute(sql`UPDATE community_uploads SET expires_at = GREATEST(expires_at, ${future(86_400)})
      WHERE id IN (${sql.join(mediaIds, sql`,`)})`);
  }
  return text ?? uploads.map((item) => item.name).join(', ');
}

async function attachments(tx: Queryable, messageId: string) {
  const media = await rows<{ upload_id: string }>(
    tx,
    sql`SELECT upload_id FROM community_message_media WHERE message_id = ${messageId}`,
  );
  return media.map((item) => item.upload_id);
}

async function reserveSend(tx: Queryable, room: Room, actor: string) {
  if (room.last_sent && room.slow_seconds) {
    const left = Math.ceil((time(room.last_sent) + room.slow_seconds * 1000 - Date.now()) / 1000);
    if (left > 0) throw new DshError('IM_SLOWMODE', 'wait before sending again', { seconds: left });
  }
  await tx.execute(sql`UPDATE community_room_members SET last_sent = clock_timestamp()
    WHERE room_id = ${room.id} AND account_id = ${actor}`);
}

export async function applyLocalMessage(
  tx: Queryable,
  actor: string,
  room: Room,
  command: MessageCommand,
) {
  switch (command.action) {
    case 'im.messages.react':
      await react(tx, room, actor, command.messageId, command.emoji, command.selected);
      break;
    case 'im.messages.vote':
      await vote(tx, room, actor, command.messageId, command.choices);
      break;
    case 'im.messages.pin':
      checkVersion(room.version, command.expectedVersion);
      if (command.messageId) await getVisibleMessages(tx, room, actor, [command.messageId]);
      await tx.execute(
        sql`UPDATE community_rooms SET pinned_id = ${command.messageId}, version = version + 1 WHERE id = ${room.id}`,
      );
      break;
    case 'im.messages.delete': {
      const messages = await rows<Message>(
        tx,
        sql`SELECT * FROM community_messages
        WHERE room_id = ${room.id} AND id IN (${sql.join(command.messageIds, sql`,`)}) AND deleted_at IS NULL`,
      );
      if (messages.length !== command.messageIds.length) throw missing();
      for (const message of messages) await deleteMessage(tx, room.id, message);
      break;
    }
    case 'im.messages.clear':
      checkVersion(room.version, command.expectedVersion);
      await tx.execute(sql`INSERT INTO community_redactions (room_id, event_id)
        SELECT room_id, matrix_event_id FROM community_messages
        WHERE room_id = ${room.id} AND seq > ${room.clear_through}::bigint AND deleted_at IS NULL
        ON CONFLICT DO NOTHING`);
      await tx.execute(sql`INSERT INTO community_redactions (room_id, event_id)
        SELECT m.room_id, e.matrix_event_id FROM community_message_edits e JOIN community_messages m ON m.id = e.message_id
        WHERE m.room_id = ${room.id} AND m.seq > ${room.clear_through}::bigint AND m.deleted_at IS NULL
        ON CONFLICT DO NOTHING`);
      await tx.execute(sql`UPDATE community_rooms SET clear_through = ${await tail(tx, room.id)}::bigint, pinned_id = NULL,
        cleared_at = clock_timestamp(), version = version + 1 WHERE id = ${room.id}`);
      break;
    case 'im.personal.update':
      await updatePersonal(tx, actor, room, command.change);
      break;
  }
}

async function updatePersonal(
  tx: Queryable,
  actor: string,
  room: Room,
  change: Extract<MessageCommand, { action: 'im.personal.update' }>['change'],
) {
  await tx.execute(sql`INSERT INTO community_personal_views (account_id, room_id)
    VALUES (${actor}, ${room.id}) ON CONFLICT DO NOTHING`);
  const where = sql`WHERE account_id = ${actor} AND room_id = ${room.id}`;
  switch (change.operation) {
    case 'pin':
    case 'mute':
    case 'archive': {
      const field = { pin: 'pinned', mute: 'muted', archive: 'archived' }[change.operation];
      await tx.execute(
        sql`UPDATE community_personal_views SET ${sql.identifier(field)} = ${change.value} ${where}`,
      );
      break;
    }
    case 'hide':
      await tx.execute(sql`UPDATE community_personal_views SET hidden = true ${where}`);
      break;
    case 'clear':
      await tx.execute(
        sql`UPDATE community_personal_views SET clear_through = ${await tail(tx, room.id)}::bigint ${where}`,
      );
      break;
    case 'hide-messages': {
      const messages = await getVisibleMessages(tx, room, actor, change.messageIds);
      await tx.execute(sql`INSERT INTO community_hidden_messages (account_id, message_id) VALUES
        ${sql.join(
          messages.map((message) => sql`(${actor}, ${message.id})`),
          sql`,`,
        )} ON CONFLICT DO NOTHING`);
      break;
    }
    case 'read': {
      const [target] = await getVisibleMessages(tx, room, actor, [change.messageId]);
      await tx.execute(sql`UPDATE community_personal_views SET read_through = greatest(read_through, ${target!.seq}::bigint), manually_unread = false,
        hidden = false ${where}`);
      break;
    }
    case 'mark-unread':
      await tx.execute(sql`UPDATE community_personal_views SET manually_unread = true ${where}`);
      break;
    case 'mark-read':
      await tx.execute(sql`UPDATE community_personal_views SET manually_unread = false ${where}`);
      break;
  }
}

async function deleteMessage(tx: Queryable, roomId: string, message: Message) {
  await tx.execute(sql`UPDATE community_messages SET deleted_at = now() WHERE id = ${message.id}`);
  await tx.execute(
    sql`UPDATE community_rooms SET pinned_id = NULL WHERE id = ${roomId} AND pinned_id = ${message.id}`,
  );
  await queueRedaction(tx, roomId, message.matrix_event_id);
  await tx.execute(sql`INSERT INTO community_redactions (event_id, room_id)
    SELECT matrix_event_id, ${roomId} FROM community_message_edits WHERE message_id = ${message.id} ON CONFLICT DO NOTHING`);
}

export async function commitDeliveries(
  tx: Queryable,
  room: Room,
  actor: string,
  commandAt: Date,
  deliveries: Delivery[],
) {
  const hidden =
    room.state === 'deleted' || (room.cleared_at && time(room.cleared_at) >= time(commandAt));
  for (const { draft, eventId } of deliveries) {
    if (hidden) {
      await queueRedaction(tx, room.id, eventId);
      continue;
    }
    if (draft.edit) {
      const updated = await one(
        tx,
        sql`UPDATE community_messages SET text = ${draft.text}, edited_at = now()
        WHERE id = ${draft.edit.id} AND deleted_at IS NULL RETURNING id`,
      );
      if (updated) {
        await tx.execute(sql`INSERT INTO community_message_edits (matrix_event_id, message_id)
          VALUES (${eventId}, ${draft.edit.id}) ON CONFLICT DO NOTHING`);
      } else await queueRedaction(tx, room.id, eventId);
      continue;
    }
    // A Matrix-side redaction can reach the inbox before the send response.
    const redacted = await one(
      tx,
      sql`SELECT 1 FROM community_matrix_events
      WHERE room_id = ${room.matrix_id} AND event->>'redacts' = ${eventId}`,
    );
    await tx.execute(sql`INSERT INTO community_messages
      (id, room_id, matrix_event_id, author_id, text, reply_to_id, announcement, forwarded, deleted_at)
      VALUES (${draft.id}, ${room.id}, ${eventId}, ${actor}, ${draft.text},
        (SELECT id FROM community_messages WHERE id = ${draft.reply?.id ?? null}),
        ${!!draft.announcement}, ${!!draft.forwarded}, ${redacted ? new Date() : null})`);
    for (const mediaId of draft.mediaIds) {
      await tx.execute(
        sql`INSERT INTO community_message_media (message_id, upload_id) VALUES (${draft.id}, ${mediaId})`,
      );
    }
    if (draft.poll) await savePoll(tx, draft.id, draft.poll);
  }
}

export function visibleAnchor(room: Room, actor: string, id: string) {
  return sql`EXISTS (SELECT 1 FROM community_messages m WHERE m.id = ${id} AND ${visibleMessages(room, actor)})`;
}
