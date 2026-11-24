import type { Migration } from '../migrator.js';

export const migration0006: Migration = {
  id: '0006_community_interactions',
  up: `
CREATE TABLE community_reactions (
  message_id uuid NOT NULL REFERENCES community_messages(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES community_accounts(id) ON DELETE CASCADE,
  emoji text NOT NULL,
  PRIMARY KEY (message_id, account_id, emoji)
);
CREATE TABLE community_polls (
  message_id uuid PRIMARY KEY REFERENCES community_messages(id) ON DELETE CASCADE,
  question text NOT NULL,
  choices jsonb NOT NULL,
  multiple boolean NOT NULL,
  anonymous boolean NOT NULL,
  closes_at timestamptz NOT NULL DEFAULT (now() + interval '7 days')
);
CREATE TABLE community_poll_votes (
  message_id uuid NOT NULL REFERENCES community_polls(message_id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES community_accounts(id) ON DELETE CASCADE,
  choices integer[] NOT NULL,
  PRIMARY KEY (message_id, account_id)
);
`,
  down: `
DROP TABLE community_poll_votes, community_polls, community_reactions;
`,
};
