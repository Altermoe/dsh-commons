import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  migrateDown,
  migrateToEmpty,
  migrateUp,
  migrationStatus,
} from '../../apps/node-server/src/db/migrator.ts';
import { migration0001 } from '../../apps/node-server/src/db/migrations/0001-init.ts';
import { sha256Hex } from '@dsh-commons/protocol';
import { createDatabase, type TestDatabase } from './helpers.ts';

let database: TestDatabase;

beforeEach(async () => {
  database = await createDatabase(false);
});

afterEach(async () => {
  await database.close();
});

describe('migrations', () => {
  it('applies both migrations exactly once', async () => {
    expect(await migrateUp(database.handle)).toEqual(['0001_init', '0002_community']);
    expect(await migrateUp(database.handle)).toEqual([]);
    expect((await migrationStatus(database.handle)).applied.map((row) => row.id)).toEqual([
      '0001_init',
      '0002_community',
    ]);
  });

  it('replays up -> down -> up', async () => {
    await migrateUp(database.handle);
    expect(await migrateDown(database.handle)).toBe('0002_community');
    expect((await migrationStatus(database.handle)).applied.map((row) => row.id)).toEqual([
      '0001_init',
    ]);
    expect(await migrateDown(database.handle)).toBe('0001_init');
    expect((await migrationStatus(database.handle)).applied).toEqual([]);

    expect(await migrateUp(database.handle)).toEqual(['0001_init', '0002_community']);
    const tables = await database.handle.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name IN ('capabilities', 'grants', 'invocations', 'community_rooms')
       ORDER BY table_name`,
    );
    expect(tables.map((row) => row.table_name)).toEqual([
      'capabilities',
      'community_rooms',
      'grants',
      'invocations',
    ]);
  });

  it('upgrades an existing P0 database without rolling back its data', async () => {
    await database.handle.exec(migration0001.up);
    await migrationStatus(database.handle);
    await database.handle.query('INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2)', [
      migration0001.id,
      sha256Hex(migration0001.up),
    ]);
    await database.handle.query("INSERT INTO providers (id, kind) VALUES ('test.p0', 'local')");
    expect(await migrateUp(database.handle)).toEqual(['0002_community']);
    expect(await database.handle.query("SELECT kind FROM providers WHERE id = 'test.p0'")).toEqual([
      { kind: 'local' },
    ]);
  });

  it('rolls everything back to an empty schema', async () => {
    await migrateUp(database.handle);
    expect(await migrateToEmpty(database.handle)).toEqual(['0002_community', '0001_init']);
    expect(await migrateDown(database.handle)).toBeNull();
  });

  it('detects a modified migration that was already applied', async () => {
    await migrateUp(database.handle);
    await database.handle.query(`UPDATE schema_migrations SET checksum = 'deadbeef'`);
    await expect(migrateUp(database.handle)).rejects.toThrow(/checksum mismatch/);
  });

  it('reports pending migrations before applying', async () => {
    expect(await migrationStatus(database.handle)).toEqual({
      applied: [],
      pending: ['0001_init', '0002_community'],
    });
  });
});
