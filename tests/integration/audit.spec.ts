import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuditService } from '../../apps/node-server/src/audit/audit.service.ts';
import { createDatabase, type TestDatabase } from './helpers.ts';

let database: TestDatabase;
let audit: AuditService;

const requestId = '11111111-1111-4111-8111-111111111111';

beforeEach(async () => {
  database = await createDatabase();
  audit = new AuditService(database.db);
});

afterEach(async () => {
  await database.close();
});

describe('AuditService', () => {
  it('records an invocation without the request or response payload', async () => {
    await audit.record({
      requestId,
      issuer: 'dsh:a',
      audience: 'dsh:b',
      capabilityId: 'echo.echo',
      capabilityVersion: '1.0.0',
      subject: 'user:alice',
      scopes: ['echo.read'],
      requestHash: 'hash-1',
      decision: 'allowed',
      outcome: 'succeeded',
      httpStatus: 200,
      durationMs: 12,
      resultSummary: { provider: 'echo' },
    });

    const rows = await audit.list({ requestId });
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row?.decision).toBe('allowed');
    expect(row?.outcome).toBe('succeeded');
    expect(row?.requestHash).toBe('hash-1');
    expect(row?.scopes).toEqual(['echo.read']);
    expect(row?.resultSummary).toEqual({ provider: 'echo' });
  });

  it('finds the latest record for a request', async () => {
    await audit.record({
      requestId,
      scopes: [],
      requestHash: 'h1',
      decision: 'denied',
      outcome: 'rejected',
      errorCode: 'SIGNATURE_INVALID',
      httpStatus: 401,
      durationMs: 1,
    });
    await audit.record({
      requestId,
      scopes: [],
      requestHash: 'h2',
      decision: 'allowed',
      outcome: 'timed_out',
      errorCode: 'PROVIDER_TIMEOUT',
      httpStatus: 504,
      durationMs: 2000,
    });

    const latest = await audit.latestFor(requestId);
    expect(latest?.outcome).toBe('timed_out');
    expect(latest?.httpStatus).toBe(504);
  });

  it('stores only metadata columns, never payloads', async () => {
    const columns = await database.handle.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'invocations'`,
    );
    const names = columns.map((column) => column.column_name).sort();
    expect(names).toContain('request_hash');
    expect(names).toContain('result_summary');
    expect(names).not.toContain('input');
    expect(names).not.toContain('output');
    expect(names).not.toContain('payload');
  });

  it('does not throw when the audit write fails', async () => {
    const broken = await createDatabase(false);
    try {
      const service = new AuditService(broken.db);
      await expect(
        service.record({
          requestId,
          scopes: [],
          requestHash: 'h',
          decision: 'denied',
          outcome: 'rejected',
          httpStatus: 401,
          durationMs: 0,
        }),
      ).resolves.toBeUndefined();
    } finally {
      await broken.close();
    }
  });

  it('returns an empty list for unknown requests', async () => {
    expect(await audit.list({ requestId: '22222222-2222-4222-8222-222222222222' })).toEqual([]);
  });
});
