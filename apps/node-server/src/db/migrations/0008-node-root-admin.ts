import type { Migration } from '../migrator.js';

export const migration0008: Migration = {
  id: '0008_node_root_admin',
  up: `
CREATE TABLE node_root_admins (
  node_id text PRIMARY KEY,
  credential_digest text NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now()
);
`,
  down: `DROP TABLE node_root_admins;`,
};
