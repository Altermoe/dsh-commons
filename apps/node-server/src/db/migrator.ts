import { sha256Hex } from '@dsh-commons/protocol';
import { MIGRATIONS } from './migrations/index.js';
import type { DbHandle } from './db.service.js';

export interface Migration {
  id: string;
  up: string;
  down: string;
}

const MIGRATION_TABLE = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  id text PRIMARY KEY,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);
`;

export interface MigrationStatus {
  applied: { id: string; appliedAt: string }[];
  pending: string[];
}

export async function migrateUp(handle: DbHandle): Promise<string[]> {
  await handle.exec(MIGRATION_TABLE);
  const rows = await handle.query<{ id: string; checksum: string }>(
    'SELECT id, checksum FROM schema_migrations ORDER BY id',
  );
  const applied = new Map(rows.map((row) => [row.id, row.checksum]));
  const migrated: string[] = [];

  for (const migration of MIGRATIONS) {
    const checksum = sha256Hex(migration.up);
    const existing = applied.get(migration.id);
    if (existing !== undefined) {
      if (existing !== checksum) {
        throw new Error(
          `migration ${migration.id} was modified after being applied (checksum mismatch)`,
        );
      }
      continue;
    }
    await handle.exec(
      `BEGIN;\n${migration.up}\nINSERT INTO schema_migrations (id, checksum) VALUES ('${migration.id}', '${checksum}');\nCOMMIT;`,
    );
    migrated.push(migration.id);
  }

  return migrated;
}

/** Rolls back the most recent migration (one step), used by `pnpm db:rollback` and tests. */
export async function migrateDown(handle: DbHandle): Promise<string | null> {
  await handle.exec(MIGRATION_TABLE);
  const rows = await handle.query<{ id: string }>(
    'SELECT id FROM schema_migrations ORDER BY id DESC LIMIT 1',
  );
  const latest = rows[0];
  if (!latest) return null;
  const migration = MIGRATIONS.find((candidate) => candidate.id === latest.id);
  if (!migration) throw new Error(`migration ${latest.id} is applied but missing from the repo`);
  await handle.exec(
    `BEGIN;\n${migration.down}\nDELETE FROM schema_migrations WHERE id = '${migration.id}';\nCOMMIT;`,
  );
  return migration.id;
}

export async function migrateToEmpty(handle: DbHandle): Promise<string[]> {
  const rolledBack: string[] = [];
  for (;;) {
    const id = await migrateDown(handle);
    if (id === null) break;
    rolledBack.push(id);
  }
  return rolledBack;
}

export async function migrationStatus(handle: DbHandle): Promise<MigrationStatus> {
  await handle.exec(MIGRATION_TABLE);
  const rows = await handle.query<{ id: string; applied_at: Date | string }>(
    'SELECT id, applied_at FROM schema_migrations ORDER BY id',
  );
  const appliedIds = new Set(rows.map((row) => row.id));
  return {
    applied: rows.map((row) => ({
      id: row.id,
      appliedAt: new Date(row.applied_at).toISOString(),
    })),
    pending: MIGRATIONS.filter((migration) => !appliedIds.has(migration.id)).map(
      (migration) => migration.id,
    ),
  };
}
