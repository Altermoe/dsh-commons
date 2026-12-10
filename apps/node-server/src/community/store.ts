import { randomUUID } from 'node:crypto';
import { DshError } from '@dsh-commons/protocol';
import { sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type { Database } from '../db/db.service.js';

export type Queryable = Pick<Database, 'execute' | 'select'>;

export async function rows<T>(db: Queryable, statement: SQL): Promise<T[]> {
  const result = await db.execute(statement);
  return result.rows as T[];
}

export async function one<T>(db: Queryable, statement: SQL): Promise<T | undefined> {
  return (await rows<T>(db, statement))[0];
}

export async function change<T>(
  db: Database,
  run: (transaction: Queryable) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    // Keep permission checks and mutations on the same side of concurrent revocations.
    await tx.execute(sql`SELECT id FROM community_write_lock WHERE id = 1 FOR UPDATE`);
    return run(tx);
  });
}

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new DshError('IM_INVALID_INPUT', 'invalid community input', {
      fields: parsed.error.issues.map((issue) => issue.path.map(String).join('.')),
    });
  }
  return parsed.data;
}

export const id = randomUUID;
export const time = (at: Date | string) => new Date(at).getTime();
export const iso = (at: Date | string) => new Date(at).toISOString();
export const future = (seconds: number) => new Date(Date.now() + seconds * 1_000);
export const forbidden = () =>
  new DshError('IM_FORBIDDEN', 'action is outside the current authorization');
export const missing = () =>
  new DshError('IM_NOT_FOUND', 'resource is unavailable to this account');
export const conflict = (message: string) => new DshError('IM_CONFLICT', message);
export const unavailable = () =>
  new DshError('IM_BACKEND_UNAVAILABLE', 'community dependency is unavailable');

export function bearer(value?: string): string | undefined {
  return /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(value ?? '')?.[1];
}
