import { DshError } from '@dsh-commons/protocol';
import type { CommunityPoll } from '@dsh-commons/protocol/community';
import { sql } from 'drizzle-orm';
import { getVisibleMessages, writable, type Room } from './resources.js';
import { missing, one, rows, type Queryable } from './store.js';

export async function react(
  tx: Queryable,
  room: Room,
  actor: string,
  messageId: string,
  emoji: string,
  selected: boolean,
) {
  writable(room);
  await getVisibleMessages(tx, room, actor, [messageId]);
  await tx.execute(
    selected
      ? sql`INSERT INTO community_reactions (message_id, account_id, emoji)
      VALUES (${messageId}, ${actor}, ${emoji}) ON CONFLICT DO NOTHING`
      : sql`DELETE FROM community_reactions WHERE message_id = ${messageId} AND account_id = ${actor} AND emoji = ${emoji}`,
  );
}

export async function savePoll(tx: Queryable, messageId: string, poll: CommunityPoll) {
  await tx.execute(sql`INSERT INTO community_polls (message_id, question, choices, multiple, anonymous)
    VALUES (${messageId}, ${poll.question}, ${JSON.stringify(poll.options)}::jsonb, ${poll.multiple}, ${poll.anonymous})`);
}

export async function vote(
  tx: Queryable,
  room: Room,
  actor: string,
  messageId: string,
  choices: number[],
) {
  writable(room);
  await getVisibleMessages(tx, room, actor, [messageId]);
  const poll = await one<{ multiple: boolean; count: number; closed: boolean }>(
    tx,
    sql`
    SELECT multiple, jsonb_array_length(choices) AS count, closes_at <= now() AS closed FROM community_polls
    WHERE message_id = ${messageId} FOR UPDATE`,
  );
  if (!poll) throw missing();
  if (poll.closed) throw new DshError('IM_CONFLICT', 'The poll has closed');
  if ((!poll.multiple && choices.length > 1) || choices.some((value) => value >= poll.count)) {
    throw new DshError('IM_INVALID_INPUT', 'Poll choices are out of range');
  }
  await tx.execute(
    choices.length === 0
      ? sql`DELETE FROM community_poll_votes WHERE message_id = ${messageId} AND account_id = ${actor}`
      : sql`INSERT INTO community_poll_votes (message_id, account_id, choices)
      VALUES (${messageId}, ${actor}, ARRAY[${sql.join(choices, sql`,`)}]::integer[])
      ON CONFLICT (message_id, account_id) DO UPDATE SET choices = EXCLUDED.choices`,
  );
}

type Reactions = { message_id: string; emoji: string; count: number; mine: boolean };
type Poll = {
  message_id: string;
  question: string;
  choices: string[];
  multiple: boolean;
  anonymous: boolean;
  closed: boolean;
};
type Votes = { message_id: string; choice: number; count: number; mine: boolean };

export async function messageInteractions(tx: Queryable, room: Room, actor: string, ids: string[]) {
  const reactions = new Map<string, { emoji: string; count: number; mine: boolean }[]>();
  const polls = new Map<
    string,
    {
      question: string;
      options: { id: string; text: string; votes: number }[];
      multiple: boolean;
      anonymous: boolean;
      closed: boolean;
      myVotes: string[];
    }
  >();
  if (ids.length === 0) return { reactions, polls };
  const keys = sql.join(ids, sql`,`);
  // Count selections only while the voter or reactor can access this room.
  const membership = sql`JOIN community_room_members m
    ON m.account_id = v.account_id AND m.room_id = ${room.id} AND m.state = 'active'
    ${
      room.space_id
        ? sql`JOIN community_space_members s ON s.account_id = v.account_id
      AND s.space_id = ${room.space_id} AND s.state = 'active'`
        : sql``
    }`;
  const [reactors, opened, voters] = await Promise.all([
    rows<Reactions>(
      tx,
      sql`SELECT v.message_id, v.emoji, count(*)::integer AS count, bool_or(v.account_id = ${actor}) AS mine
      FROM community_reactions v ${membership} WHERE v.message_id IN (${keys})
      GROUP BY v.message_id, v.emoji ORDER BY v.emoji`,
    ),
    rows<Poll>(
      tx,
      sql`SELECT message_id, question, choices, multiple, anonymous, closes_at <= now() AS closed
      FROM community_polls WHERE message_id IN (${keys})`,
    ),
    rows<Votes>(
      tx,
      sql`SELECT v.message_id, option.choice, count(*)::integer AS count, bool_or(v.account_id = ${actor}) AS mine
      FROM community_poll_votes v ${membership} CROSS JOIN LATERAL unnest(v.choices) AS option(choice)
      WHERE v.message_id IN (${keys}) GROUP BY v.message_id, option.choice`,
    ),
  ]);
  for (const { message_id, ...entry } of reactors) {
    const previous = reactions.get(message_id) ?? [];
    previous.push(entry);
    reactions.set(message_id, previous);
  }
  for (const poll of opened) {
    const totals = voters.filter((item) => item.message_id === poll.message_id);
    polls.set(poll.message_id, {
      question: poll.question,
      multiple: poll.multiple,
      anonymous: poll.anonymous,
      closed: poll.closed,
      options: poll.choices.map((text, i) => ({
        id: String(i),
        text,
        votes: totals.find((item) => item.choice === i)?.count ?? 0,
      })),
      myVotes: totals.filter((item) => item.mine).map((item) => String(item.choice)),
    });
  }
  return { reactions, polls };
}
