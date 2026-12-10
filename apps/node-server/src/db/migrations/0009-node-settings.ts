import type { Migration } from '../migrator.js';

export const migration0009: Migration = {
  id: '0009_node_settings',
  up: `
CREATE TABLE node_settings (
  node_id text PRIMARY KEY,
  revision bigint NOT NULL CHECK (revision > 0),
  settings jsonb NOT NULL
);
CREATE INDEX community_messages_created_idx ON community_messages (created_at, id);
CREATE INDEX community_messages_reply_idx ON community_messages (reply_to_id) WHERE reply_to_id IS NOT NULL;
CREATE INDEX community_message_edits_message_idx ON community_message_edits (message_id);
CREATE INDEX community_hidden_messages_message_idx ON community_hidden_messages (message_id);

-- Completed operations only need metadata for authorization and idempotency.
UPDATE community_operations SET command = command - 'poll'
WHERE state <> 'pending' AND command->>'action' = 'im.messages.poll' AND command ? 'poll';
`,
  down: `
DROP INDEX community_hidden_messages_message_idx;
DROP INDEX community_message_edits_message_idx;
DROP INDEX community_messages_reply_idx;
DROP INDEX community_messages_created_idx;
DROP TABLE node_settings;
`,
};
