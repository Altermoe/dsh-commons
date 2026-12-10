import type { Migration } from '../migrator.js';

export const migration0010: Migration = {
  id: '0010_community_operator_grants',
  up: `
ALTER TABLE community_space_members ADD COLUMN node_operator_granted_at timestamptz;
ALTER TABLE community_space_members ADD CONSTRAINT community_node_operator_active
  CHECK (node_operator_granted_at IS NULL OR (state = 'active' AND role IN ('owner', 'admin')));
`,
  down: `
ALTER TABLE community_space_members DROP CONSTRAINT community_node_operator_active;
ALTER TABLE community_space_members DROP COLUMN node_operator_granted_at;
`,
};
