import 'reflect-metadata';
import { loadConfig } from '../config/env.js';
import { loadDotEnvFile } from '../config/load-env.js';
import { createPgHandle, createPgliteHandle, type DbHandle } from '../db/db.service.js';
import { migrateDown, migrateUp, migrationStatus } from '../db/migrator.js';

async function main(): Promise<void> {
  const command = process.argv[2] ?? 'up';
  loadDotEnvFile();
  const config = loadConfig();
  const handle: DbHandle =
    config.db.driver === 'pg'
      ? await createPgHandle(config.db.url as string)
      : await createPgliteHandle(config.db.pgliteDir);

  try {
    switch (command) {
      case 'up': {
        const applied = await migrateUp(handle);
        console.log(
          applied.length === 0 ? 'no pending migrations' : `applied: ${applied.join(', ')}`,
        );
        break;
      }
      case 'down': {
        const rolledBack = await migrateDown(handle);
        console.log(rolledBack === null ? 'nothing to roll back' : `rolled back: ${rolledBack}`);
        break;
      }
      case 'status': {
        console.log(JSON.stringify(await migrationStatus(handle), null, 2));
        break;
      }
      default:
        throw new Error(`unknown command "${command}" (expected up|down|status)`);
    }
  } finally {
    await handle.close();
  }
}

await main();
