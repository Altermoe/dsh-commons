import { sql } from 'drizzle-orm';
import type { Database } from '../db/db.service.js';
import type { NodeSettingsService } from '../identity/node-settings.service.js';
import { change, rows } from './store.js';

const batchSize = 500;

export async function pruneChatHistory(
  database: Database,
  settings: NodeSettingsService,
  now = new Date(),
): Promise<boolean> {
  return change(database, async (tx) => {
    const {
      settings: { chatRetentionDays },
    } = await settings.read(tx);
    if (chatRetentionDays === 0) return false;
    const cutoff = new Date(now.getTime() - chatRetentionDays * 86_400_000);
    const expired = await rows<{ id: string }>(
      tx,
      sql`
      SELECT id FROM community_messages WHERE created_at < ${cutoff}
      ORDER BY created_at, id LIMIT ${batchSize}
    `,
    );
    if (expired.length === 0) return false;

    const ids = sql.join(
      expired.map((message) => message.id),
      sql`, `,
    );
    await tx.execute(sql`
      INSERT INTO community_redactions (room_id, event_id)
      SELECT room_id, matrix_event_id FROM community_messages WHERE id IN (${ids})
      UNION ALL
      SELECT m.room_id, e.matrix_event_id FROM community_message_edits e
      JOIN community_messages m ON m.id = e.message_id WHERE m.id IN (${ids})
      ON CONFLICT DO NOTHING
    `);
    await tx.execute(sql`
      UPDATE community_rooms SET pinned_id = NULL, version = version + 1 WHERE pinned_id IN (${ids})
    `);
    await tx.execute(
      sql`UPDATE community_messages SET reply_to_id = NULL WHERE reply_to_id IN (${ids})`,
    );
    await tx.execute(sql`DELETE FROM community_message_edits WHERE message_id IN (${ids})`);
    await tx.execute(sql`DELETE FROM community_hidden_messages WHERE message_id IN (${ids})`);
    await tx.execute(sql`DELETE FROM community_message_media WHERE message_id IN (${ids})`);
    await tx.execute(sql`DELETE FROM community_messages WHERE id IN (${ids})`);
    return expired.length === batchSize;
  });
}
