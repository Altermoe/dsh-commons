import { expect, it } from 'vitest';
import { createPgliteHandle, type DbHandle } from '../../apps/node-server/src/db/db.service.ts';
import { MIGRATIONS } from '../../apps/node-server/src/db/migrations/index.ts';
import { migrateUp } from '../../apps/node-server/src/db/migrator.ts';
import { createPgliteTemplate } from '../../apps/node-server/src/testing/pglite-template.ts';

it('restores independent databases that each run all migrations', async () => {
  const template = await createPgliteTemplate();
  const first = await createPgliteHandle(template);
  let second: DbHandle | undefined;
  const migrationTable = "SELECT to_regclass('public.schema_migrations') AS name";
  const migrationIds = MIGRATIONS.map(({ id }) => id);

  try {
    second = await createPgliteHandle(template);
    expect(await first.query(migrationTable)).toEqual([{ name: null }]);
    expect(await migrateUp(first)).toEqual(migrationIds);
    expect(await second.query(migrationTable)).toEqual([{ name: null }]);
    expect(await migrateUp(second)).toEqual(migrationIds);
  } finally {
    await Promise.all([first.close(), second?.close()]);
  }
});
