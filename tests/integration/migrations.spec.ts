import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  migrateDown,
  migrateToEmpty,
  migrateUp,
  migrationStatus,
} from '../../apps/node-server/src/db/migrator.ts';
import { createDatabase, type TestDatabase } from './helpers.ts';

let database: TestDatabase;

beforeEach(async () => {
  database = await createDatabase(false);
});

afterEach(async () => {
  await database.close();
});

describe('migrations', () => {
  it('applies the initial migration exactly once', async () => {
    expect(await migrateUp(database.handle)).toEqual(['0001_init']);
    expect(await migrateUp(database.handle)).toEqual([]);
    expect((await migrationStatus(database.handle)).applied.map((row) => row.id)).toEqual([
      '0001_init',
    ]);
  });

  it('replays up -> down -> up', async () => {
    await migrateUp(database.handle);
    expect(await migrateDown(database.handle)).toBe('0001_init');
    expect((await migrationStatus(database.handle)).applied).toEqual([]);

    expect(await migrateUp(database.handle)).toEqual(['0001_init']);
    const tables = await database.handle.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name IN ('capabilities', 'grants', 'invocations')
       ORDER BY table_name`,
    );
    expect(tables.map((row) => row.table_name)).toEqual(['capabilities', 'grants', 'invocations']);
  });

  it('rolls everything back to an empty schema', async () => {
    await migrateUp(database.handle);
    expect(await migrateToEmpty(database.handle)).toEqual(['0001_init']);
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
      pending: ['0001_init'],
    });
  });
});
