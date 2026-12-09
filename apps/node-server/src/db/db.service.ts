import { Inject, Injectable } from '@nestjs/common';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { DB_HANDLE } from '../common/tokens.js';
import * as schema from './schema.js';

/**
 * The query builder surface is identical for both drivers; the node-postgres
 * type is used as the canonical type and PGlite is cast to it. No driver
 * specific API (e.g. `$client`) is used by the application.
 */
export type Database = NodePgDatabase<typeof schema>;

@Injectable()
export class DbService {
  constructor(@Inject(DB_HANDLE) private readonly handle: DbHandle) {}

  get db(): Database {
    return this.handle.db;
  }

  get driver(): 'pg' | 'pglite' {
    return this.handle.driver;
  }

  async ping(): Promise<void> {
    await this.handle.ping();
  }
}

export interface DbHandle {
  readonly driver: 'pg' | 'pglite';
  readonly db: Database;
  exec(sql: string): Promise<void>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  ping(): Promise<void>;
  close(): Promise<void>;
}

export async function createPgHandle(connectionString: string): Promise<DbHandle> {
  const pool = new Pool({ connectionString, max: 10 });
  const db = drizzlePg(pool, { schema }) as unknown as Database;
  return {
    driver: 'pg',
    db,
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
    async query<T>(sql: string, params?: unknown[]): Promise<T[]> {
      const result = await pool.query(sql, params as unknown[] | undefined);
      return result.rows as T[];
    },
    async ping(): Promise<void> {
      await pool.query('SELECT 1');
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

/**
 * Embedded PostgreSQL (WASM). Same SQL engine, same constraint semantics as the
 * Docker image, no daemon required. Used by integration and e2e tests.
 */
export async function createPgliteHandle(dataDir?: string | Blob): Promise<DbHandle> {
  const { PGlite } = await import('@electric-sql/pglite');
  const pglite =
    typeof dataDir === 'string' ? new PGlite(dataDir) : new PGlite({ loadDataDir: dataDir });
  await pglite.waitReady;
  const db = drizzlePglite(pglite, { schema }) as unknown as Database;
  return {
    driver: 'pglite',
    db,
    async exec(sql: string): Promise<void> {
      await pglite.exec(sql);
    },
    async query<T>(sql: string, params?: unknown[]): Promise<T[]> {
      const result = await pglite.query<T>(sql, params);
      return result.rows;
    },
    async ping(): Promise<void> {
      await pglite.query('SELECT 1');
    },
    async close(): Promise<void> {
      await pglite.close();
    },
  };
}

export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { code?: unknown; message?: unknown; cause?: unknown };
  if (candidate.code === '23505') return true;
  if (typeof candidate.message === 'string' && candidate.message.includes('duplicate key value')) {
    return true;
  }
  if (candidate.cause && candidate.cause !== error) return isUniqueViolation(candidate.cause);
  return false;
}
