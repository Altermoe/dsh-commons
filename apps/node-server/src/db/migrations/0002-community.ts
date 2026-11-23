import type { Migration } from '../migrator.js';

export const migration0002: Migration = {
  id: '0002_community',
  up: `
CREATE TABLE community_write_lock (id integer PRIMARY KEY CHECK (id = 1));
INSERT INTO community_write_lock VALUES (1);

CREATE TABLE community_accounts (
  id uuid PRIMARY KEY,
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE community_credentials (
  id text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES community_accounts,
  public_key bytea NOT NULL,
  counter bigint NOT NULL CHECK (counter >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX community_credentials_account ON community_credentials (account_id);
CREATE TABLE community_recovery (
  digest text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES community_accounts
);
CREATE INDEX community_recovery_account ON community_recovery (account_id);

CREATE TABLE community_sessions (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES community_accounts,
  label text NOT NULL,
  access_digest text NOT NULL UNIQUE,
  refresh_digest text NOT NULL UNIQUE,
  access_until timestamptz NOT NULL,
  refresh_until timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX community_sessions_account ON community_sessions (account_id);
CREATE TABLE community_operators (
  digest text PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES community_sessions,
  expires_at timestamptz NOT NULL
);
CREATE TABLE community_devices (
  digest text PRIMARY KEY,
  code_digest text NOT NULL UNIQUE,
  mode text NOT NULL CHECK (mode IN ('create', 'existing', 'operate', 'add-passkey', 'recover')),
  label text NOT NULL,
  session_id uuid REFERENCES community_sessions,
  account_id uuid REFERENCES community_accounts,
  denied_at timestamptz,
  redeemed_at timestamptz,
  expires_at timestamptz NOT NULL
);
CREATE TABLE community_challenges (
  challenge text PRIMARY KEY,
  device_digest text NOT NULL REFERENCES community_devices ON DELETE CASCADE,
  account_id uuid NOT NULL,
  display_name text,
  recovery_digest text,
  expires_at timestamptz NOT NULL
);
CREATE TABLE community_auth_limits (
  bucket text PRIMARY KEY,
  hits integer NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE community_packages (
  id uuid PRIMARY KEY,
  bootstrap_key text NOT NULL UNIQUE,
  owner_id uuid NOT NULL REFERENCES community_accounts,
  title text NOT NULL,
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'paused', 'retired')),
  version integer NOT NULL DEFAULT 1
);
CREATE TABLE community_delegations (
  package_id uuid NOT NULL REFERENCES community_packages,
  account_id uuid NOT NULL REFERENCES community_accounts,
  scopes text[] NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (package_id, account_id)
);
CREATE TABLE community_spaces (
  id uuid PRIMARY KEY,
  package_id uuid NOT NULL REFERENCES community_packages,
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL,
  color text NOT NULL,
  listed boolean NOT NULL DEFAULT false,
  join_policy text NOT NULL DEFAULT 'invite' CHECK (join_policy IN ('invite', 'open')),
  version integer NOT NULL DEFAULT 1
);
CREATE TABLE community_space_members (
  space_id uuid NOT NULL REFERENCES community_spaces,
  account_id uuid NOT NULL REFERENCES community_accounts,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  state text NOT NULL CHECK (state IN ('active', 'left', 'banned')),
  PRIMARY KEY (space_id, account_id)
);
CREATE TABLE community_invites (
  id uuid PRIMARY KEY,
  space_id uuid NOT NULL REFERENCES community_spaces,
  digest text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  max_uses integer NOT NULL CHECK (max_uses > 0),
  used integer NOT NULL DEFAULT 0 CHECK (used >= 0 AND used <= max_uses),
  revoked_at timestamptz
);
CREATE INDEX community_invites_space ON community_invites (space_id, id);

CREATE TABLE community_rooms (
  id uuid PRIMARY KEY,
  package_id uuid NOT NULL REFERENCES community_packages,
  space_id uuid REFERENCES community_spaces,
  position bigint GENERATED ALWAYS AS IDENTITY,
  title text NOT NULL,
  description text NOT NULL,
  color text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('group', 'channel')),
  public_join boolean NOT NULL,
  matrix_id text UNIQUE,
  state text NOT NULL CHECK (state IN ('pending', 'active', 'archived', 'deleted')),
  encrypted boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  slow_seconds integer NOT NULL DEFAULT 0 CHECK (slow_seconds >= 0),
  clear_through bigint NOT NULL DEFAULT 0,
  cleared_at timestamptz,
  pinned_id uuid
);
CREATE INDEX community_rooms_space ON community_rooms (space_id, position);
CREATE TABLE community_room_members (
  room_id uuid NOT NULL REFERENCES community_rooms,
  account_id uuid NOT NULL REFERENCES community_accounts,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  state text NOT NULL CHECK (state IN ('pending', 'active', 'left', 'banned')),
  reservation uuid,
  joined_through bigint NOT NULL DEFAULT 0,
  joined_at timestamptz,
  last_sent timestamptz,
  PRIMARY KEY (room_id, account_id)
);
CREATE UNIQUE INDEX community_room_one_owner ON community_room_members (room_id) WHERE role = 'owner';
CREATE INDEX community_room_members_account ON community_room_members (account_id, room_id);

CREATE TABLE community_operations (
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  actor_id uuid NOT NULL REFERENCES community_accounts,
  id uuid NOT NULL,
  session_id uuid NOT NULL REFERENCES community_sessions,
  operator_digest text,
  fingerprint text NOT NULL,
  command jsonb,
  queue_key uuid,
  context jsonb,
  result_id uuid,
  state text NOT NULL CHECK (state IN ('pending', 'succeeded', 'failed')),
  error jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_id uuid,
  leased_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  PRIMARY KEY (actor_id, id)
);
CREATE INDEX community_operations_pending ON community_operations (queue_key, seq) WHERE state = 'pending';

CREATE TABLE community_messages (
  id uuid PRIMARY KEY,
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  room_id uuid NOT NULL REFERENCES community_rooms,
  matrix_event_id text NOT NULL UNIQUE,
  author_id uuid NOT NULL REFERENCES community_accounts,
  text text NOT NULL,
  announcement boolean NOT NULL DEFAULT false,
  reply_to_id uuid REFERENCES community_messages,
  forwarded boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  deleted_at timestamptz
);
CREATE INDEX community_messages_room_seq ON community_messages (room_id, seq DESC);
CREATE TABLE community_message_edits (
  matrix_event_id text PRIMARY KEY,
  message_id uuid NOT NULL REFERENCES community_messages
);
CREATE TABLE community_personal_views (
  account_id uuid NOT NULL REFERENCES community_accounts,
  room_id uuid NOT NULL REFERENCES community_rooms,
  pinned boolean NOT NULL DEFAULT false,
  muted boolean NOT NULL DEFAULT false,
  archived boolean NOT NULL DEFAULT false,
  hidden boolean NOT NULL DEFAULT false,
  clear_through bigint NOT NULL DEFAULT 0,
  read_through bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, room_id)
);
CREATE TABLE community_hidden_messages (
  account_id uuid NOT NULL REFERENCES community_accounts,
  message_id uuid NOT NULL REFERENCES community_messages,
  PRIMARY KEY (account_id, message_id)
);

CREATE TABLE community_audit (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES community_accounts,
  operation_id uuid,
  package_id uuid NOT NULL REFERENCES community_packages,
  space_id uuid REFERENCES community_spaces,
  room_id uuid REFERENCES community_rooms,
  action text NOT NULL,
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (actor_id, operation_id)
);
CREATE INDEX community_audit_package ON community_audit (package_id, seq DESC);
CREATE INDEX community_audit_room ON community_audit (room_id, seq DESC);

CREATE TABLE community_matrix_batches (id text PRIMARY KEY, received_at timestamptz DEFAULT now());
CREATE TABLE community_matrix_events (
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  id text PRIMARY KEY,
  room_id text NOT NULL,
  event jsonb NOT NULL,
  processed_at timestamptz
);
CREATE INDEX community_matrix_events_pending ON community_matrix_events (seq) WHERE processed_at IS NULL;
CREATE TABLE community_matrix_sends (
  transaction_id text PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES community_rooms,
  actor_id uuid NOT NULL REFERENCES community_accounts,
  operation_id uuid NOT NULL,
  sender text NOT NULL,
  event_id text,
  canceled boolean NOT NULL DEFAULT false
);
CREATE INDEX community_matrix_sends_operation ON community_matrix_sends (actor_id, operation_id);
CREATE TABLE community_matrix_cleanup (
  room_id uuid NOT NULL REFERENCES community_rooms,
  account_id uuid NOT NULL REFERENCES community_accounts,
  generation uuid NOT NULL,
  run_after timestamptz NOT NULL DEFAULT now(),
  running_until timestamptz,
  PRIMARY KEY (room_id, account_id)
);
CREATE TABLE community_redactions (
  event_id text PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES community_rooms,
  run_after timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE community_uploads (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES community_rooms,
  owner_id uuid NOT NULL REFERENCES community_accounts,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('image', 'audio', 'video', 'file')),
  content_type text,
  size integer NOT NULL CHECK (size > 0),
  completed_at timestamptz,
  finalizing_id uuid,
  finalizing_until timestamptz,
  expires_at timestamptz NOT NULL,
  deleting boolean NOT NULL DEFAULT false
);
CREATE INDEX community_uploads_owner ON community_uploads (owner_id, expires_at);
CREATE INDEX community_uploads_expiry ON community_uploads (expires_at);
CREATE TABLE community_upload_parts (
  upload_id uuid NOT NULL REFERENCES community_uploads ON DELETE CASCADE,
  part integer NOT NULL CHECK (part >= 0),
  data bytea NOT NULL,
  PRIMARY KEY (upload_id, part)
);
CREATE TABLE community_message_media (
  message_id uuid NOT NULL REFERENCES community_messages,
  upload_id uuid NOT NULL REFERENCES community_uploads,
  PRIMARY KEY (message_id, upload_id)
);
CREATE INDEX community_message_media_upload ON community_message_media (upload_id);
CREATE TABLE community_pending_media (
  actor_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  upload_id uuid NOT NULL REFERENCES community_uploads,
  PRIMARY KEY (actor_id, operation_id, upload_id),
  FOREIGN KEY (actor_id, operation_id) REFERENCES community_operations (actor_id, id)
);
CREATE INDEX community_pending_media_upload ON community_pending_media (upload_id);
`,
  down: `
DROP TABLE community_pending_media, community_message_media, community_upload_parts, community_uploads, community_redactions, community_message_edits,
  community_matrix_cleanup, community_matrix_sends, community_matrix_events, community_matrix_batches,
  community_audit, community_hidden_messages, community_personal_views, community_messages,
  community_operations, community_room_members, community_rooms, community_invites,
  community_space_members, community_spaces, community_delegations, community_packages,
  community_challenges, community_devices, community_auth_limits, community_operators,
  community_sessions, community_recovery, community_credentials, community_accounts,
  community_write_lock;
`,
};
