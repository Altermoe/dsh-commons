import type { CapabilityManifest } from '@dsh-commons/protocol';
import {
  createPgliteHandle,
  DbService,
  type DbHandle,
} from '../../apps/node-server/src/db/db.service.ts';
import { migrateUp } from '../../apps/node-server/src/db/migrator.ts';

export interface TestDatabase {
  handle: DbHandle;
  db: DbService;
  close(): Promise<void>;
}

export async function createDatabase(migrate = true): Promise<TestDatabase> {
  const handle = await createPgliteHandle();
  if (migrate) await migrateUp(handle);
  return {
    handle,
    db: new DbService(handle),
    close: () => handle.close(),
  };
}

export function testManifest(overrides: Partial<CapabilityManifest> = {}): CapabilityManifest {
  return {
    schemaVersion: 'dsh.manifest/1',
    id: 'echo.echo',
    version: '1.0.0',
    title: 'Echo',
    description: 'Echoes its input',
    provider: { id: 'echo', kind: 'local' },
    requiredScopes: ['echo.read'],
    input: { mediaType: 'application/json' },
    output: { mediaType: 'application/json' },
    tags: [],
    publishedAt: '2026-11-16T00:00:00.000Z',
    ...overrides,
  };
}
