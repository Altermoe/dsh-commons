import type { Migration } from '../migrator.js';

export const migration0005: Migration = {
  id: '0005_peer_expiry',
  up: `
ALTER TABLE peers ADD COLUMN valid_until timestamptz;
CREATE INDEX invocations_subject_idx ON invocations (subject, created_at DESC, invocation_id DESC);
`,
  down: `
DROP INDEX invocations_subject_idx;
ALTER TABLE peers DROP COLUMN valid_until;
`,
};
