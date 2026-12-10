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
const ids = [
  '0001_init',
  '0002_community',
  '0003_capability_operations',
  '0004_community_profile',
  '0005_peer_expiry',
  '0006_community_interactions',
  '0007_channel_governance',
  '0008_node_root_admin',
  '0009_node_settings',
  '0010_community_operator_grants',
];

beforeEach(async () => {
  database = await createDatabase(false);
});

afterEach(async () => {
  await database.close();
});

describe('migrations', () => {
  it('applies all migrations exactly once', async () => {
    expect(await migrateUp(database.handle)).toEqual(ids);
    expect(await migrateUp(database.handle)).toEqual([]);
    expect((await migrationStatus(database.handle)).applied.map((row) => row.id)).toEqual(ids);
  });

  it('replays up -> down -> up', async () => {
    await migrateUp(database.handle);
    expect(await migrateDown(database.handle)).toBe('0010_community_operator_grants');
    expect(await migrateDown(database.handle)).toBe('0009_node_settings');
    expect(await migrateDown(database.handle)).toBe('0008_node_root_admin');
    expect(await migrateDown(database.handle)).toBe('0007_channel_governance');
    expect(await migrateDown(database.handle)).toBe('0006_community_interactions');
    expect(await migrateDown(database.handle)).toBe('0005_peer_expiry');
    expect(await migrateDown(database.handle)).toBe('0004_community_profile');
    expect(await migrateDown(database.handle)).toBe('0003_capability_operations');
    expect(await migrateDown(database.handle)).toBe('0002_community');
    expect((await migrationStatus(database.handle)).applied.map((row) => row.id)).toEqual([
      '0001_init',
    ]);
    expect(await migrateDown(database.handle)).toBe('0001_init');
    expect((await migrationStatus(database.handle)).applied).toEqual([]);

    expect(await migrateUp(database.handle)).toEqual(ids);
    const tables = await database.handle.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name IN (
         'capabilities', 'grants', 'invocations', 'community_rooms',
         'community_governance_proposals', 'community_room_avatars', 'node_root_admins', 'node_settings'
       )
       ORDER BY table_name`,
    );
    expect(tables.map((row) => row.table_name)).toEqual([
      'capabilities',
      'community_governance_proposals',
      'community_room_avatars',
      'community_rooms',
      'grants',
      'invocations',
      'node_root_admins',
      'node_settings',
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
    await database.handle
      .query(`INSERT INTO invocations (request_id, request_hash, decision, outcome, http_status, duration_ms)
      VALUES ('old', 'hash', 'allowed', 'succeeded', 200, 1)`);
    expect(await migrateUp(database.handle)).toEqual(ids.slice(1));
    expect(await database.handle.query("SELECT kind FROM providers WHERE id = 'test.p0'")).toEqual([
      { kind: 'local' },
    ]);
    expect(
      await database.handle.query("SELECT request_hash FROM invocations WHERE request_id = 'old'"),
    ).toEqual([{ request_hash: 'hash' }]);
    expect(await migrateDown(database.handle)).toBe('0010_community_operator_grants');
    expect(await migrateDown(database.handle)).toBe('0009_node_settings');
    expect(await migrateDown(database.handle)).toBe('0008_node_root_admin');
    expect(await migrateDown(database.handle)).toBe('0007_channel_governance');
    expect(await migrateDown(database.handle)).toBe('0006_community_interactions');
    expect(await migrateDown(database.handle)).toBe('0005_peer_expiry');
    expect(await migrateDown(database.handle)).toBe('0004_community_profile');
    expect(await migrateDown(database.handle)).toBe('0003_capability_operations');
    expect(
      await database.handle.query("SELECT request_hash FROM invocations WHERE request_id = 'old'"),
    ).toEqual([{ request_hash: 'hash' }]);
  });

  it('rolls everything back to an empty schema', async () => {
    await migrateUp(database.handle);
    expect(await migrateToEmpty(database.handle)).toEqual(ids.toReversed());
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
      pending: ids,
    });
  });
});
