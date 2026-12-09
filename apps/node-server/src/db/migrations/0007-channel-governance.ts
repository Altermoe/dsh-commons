import type { Migration } from '../migrator.js';

export const migration0007: Migration = {
  id: '0007_channel_governance',
  up: `
CREATE TABLE community_room_avatars (
  room_id uuid PRIMARY KEY REFERENCES community_rooms(id),
  png bytea,
  version integer NOT NULL CHECK (version > 0)
);

CREATE TABLE community_governance (
  room_id uuid PRIMARY KEY REFERENCES community_rooms(id),
  rule text,
  rule_version integer NOT NULL DEFAULT 0,
  agent_name text,
  agent_digest text UNIQUE,
  agent_version integer NOT NULL DEFAULT 0,
  CHECK ((agent_name IS NULL) = (agent_digest IS NULL))
);

CREATE TABLE community_governance_proposals (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES community_governance(room_id),
  author_id uuid NOT NULL REFERENCES community_accounts(id),
  text text NOT NULL,
  candidate_png bytea NOT NULL,
  original_png bytea,
  original_version integer NOT NULL,
  applied_version integer,
  rule_version integer NOT NULL,
  agent_version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  closes_at timestamptz NOT NULL,
  restore_at timestamptz NOT NULL,
  eligible integer NOT NULL CHECK (eligible > 0),
  yes integer NOT NULL DEFAULT 0,
  no integer NOT NULL DEFAULT 0,
  reason text,
  receipt text,
  status text NOT NULL DEFAULT 'voting' CHECK (status IN (
    'voting', 'rejected', 'pending', 'approved', 'denied', 'applied', 'restored',
    'superseded', 'expired', 'invalidated'
  )),
  CHECK (closes_at < restore_at)
);
CREATE INDEX community_governance_room_proposals
  ON community_governance_proposals (room_id, created_at DESC, id);
CREATE INDEX community_governance_close
  ON community_governance_proposals (closes_at) WHERE status = 'voting';
CREATE INDEX community_governance_restore
  ON community_governance_proposals (restore_at) WHERE status IN ('pending', 'approved', 'applied');

CREATE TABLE community_governance_electors (
  proposal_id uuid NOT NULL REFERENCES community_governance_proposals(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES community_accounts(id),
  room_active boolean NOT NULL DEFAULT true,
  space_active boolean NOT NULL DEFAULT true,
  vote text CHECK (vote IN ('yes', 'no')),
  PRIMARY KEY (proposal_id, account_id)
);

-- Keep the initial electorate and track access only before the deadline. This
-- lets a delayed worker seal votes as they stood at close, after a restart too.
CREATE FUNCTION community_governance_room_member() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE community_governance_electors e
  SET room_active = CASE WHEN TG_OP = 'DELETE' THEN false ELSE NEW.state = 'active' END
  FROM community_governance_proposals p
  WHERE p.id = e.proposal_id
    AND p.room_id = CASE WHEN TG_OP = 'DELETE' THEN OLD.room_id ELSE NEW.room_id END
    AND e.account_id = CASE WHEN TG_OP = 'DELETE' THEN OLD.account_id ELSE NEW.account_id END
    AND p.status = 'voting' AND clock_timestamp() < p.closes_at;
  RETURN NULL;
END;
$$;
CREATE TRIGGER community_governance_room_member_state
  AFTER INSERT OR UPDATE OF state OR DELETE ON community_room_members
  FOR EACH ROW EXECUTE FUNCTION community_governance_room_member();

CREATE FUNCTION community_governance_space_member() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE community_governance_electors e
  SET space_active = CASE WHEN TG_OP = 'DELETE' THEN false ELSE NEW.state = 'active' END
  FROM community_governance_proposals p JOIN community_rooms r ON r.id = p.room_id
  WHERE p.id = e.proposal_id
    AND r.space_id = CASE WHEN TG_OP = 'DELETE' THEN OLD.space_id ELSE NEW.space_id END
    AND e.account_id = CASE WHEN TG_OP = 'DELETE' THEN OLD.account_id ELSE NEW.account_id END
    AND p.status = 'voting' AND clock_timestamp() < p.closes_at;
  RETURN NULL;
END;
$$;
CREATE TRIGGER community_governance_space_member_state
  AFTER INSERT OR UPDATE OF state OR DELETE ON community_space_members
  FOR EACH ROW EXECUTE FUNCTION community_governance_space_member();

CREATE FUNCTION community_governance_room_move() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE community_governance_electors e
  SET space_active = NEW.space_id IS NULL OR EXISTS (
    SELECT 1 FROM community_space_members m
    WHERE m.space_id = NEW.space_id AND m.account_id = e.account_id AND m.state = 'active'
  )
  FROM community_governance_proposals p
  WHERE p.id = e.proposal_id AND p.room_id = NEW.id
    AND p.status = 'voting' AND clock_timestamp() < p.closes_at;
  RETURN NULL;
END;
$$;
CREATE TRIGGER community_governance_move
  AFTER UPDATE OF space_id ON community_rooms
  FOR EACH ROW WHEN (OLD.space_id IS DISTINCT FROM NEW.space_id)
  EXECUTE FUNCTION community_governance_room_move();
`,
  down: `
DROP TRIGGER community_governance_move ON community_rooms;
DROP TRIGGER community_governance_space_member_state ON community_space_members;
DROP TRIGGER community_governance_room_member_state ON community_room_members;
DROP FUNCTION community_governance_room_move(), community_governance_space_member(),
  community_governance_room_member();
DROP TABLE community_governance_electors, community_governance_proposals, community_governance;
DROP TABLE community_room_avatars;
`,
};
