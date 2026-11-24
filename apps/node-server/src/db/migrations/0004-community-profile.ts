import type { Migration } from '../migrator.js';

export const migration0004: Migration = {
  id: '0004_community_profile',
  up: `
ALTER TABLE community_accounts ADD COLUMN avatar_png bytea;
ALTER TABLE community_accounts ADD CHECK (avatar_png IS NULL OR octet_length(avatar_png) <= 73728);
ALTER TABLE community_personal_views ADD COLUMN manually_unread boolean NOT NULL DEFAULT false;
`,
  down: `
ALTER TABLE community_personal_views DROP COLUMN manually_unread;
ALTER TABLE community_accounts DROP COLUMN avatar_png;
`,
};
