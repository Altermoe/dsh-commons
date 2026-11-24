import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuditService } from '../../apps/node-server/src/audit/audit.service.ts';
import { AuditMaintenance } from '../../apps/node-server/src/audit/maintenance.ts';
import { testConfig } from '../../apps/node-server/src/testing/node-harness.ts';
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

  it('exports every row once using timestamp precision and an independent tie breaker', async () => {
    await database.handle.exec(`
      INSERT INTO invocations (request_id, request_hash, decision, outcome, http_status, duration_ms, created_at)
      VALUES ('a','1','allowed','succeeded',200,1,'2025-12-01 00:00:00.000101Z'),
        ('b','2','allowed','succeeded',200,1,'2025-12-01 00:00:00.000102Z'),
        ('c','3','allowed','succeeded',200,1,'2025-12-01 00:00:00.000102Z');
    `);
    const first = await audit.exportPage({ limit: 1 });
    expect(['b', 'c']).toContain(first.items[0]?.requestId);
    const second = await audit.exportPage({ limit: 2, cursor: first.next });
    expect(second.items.at(-1)?.requestId).toBe('a');
    expect(new Set([...first.items, ...second.items].map((item) => item.requestId))).toEqual(
      new Set(['a', 'b', 'c']),
    );
    expect(second.next).toBeUndefined();
    await expect(audit.exportPage({ limit: 2, cursor: 'invalid' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('enforces retention across monthly and default partitions and preserves the skew window', async () => {
    await database.handle.exec(`
      CREATE TABLE invocations_m202001 PARTITION OF invocations FOR VALUES FROM ('2020-01-01Z') TO ('2020-02-01Z');
      INSERT INTO invocations (request_id, request_hash, decision, outcome, http_status, duration_ms, created_at)
      VALUES ('partitioned','1','allowed','succeeded',200,1,'2020-01-05Z'),
        ('default','2','allowed','succeeded',200,1,'2020-03-05Z'),
        ('current','3','allowed','succeeded',200,1,now());
      INSERT INTO seen_nonces (issuer,nonce,request_id,expires_at)
      VALUES ('peer','expired','a',now() - interval '2 minutes'),
        ('peer','inside-skew','b',now() - interval '15 seconds');
    `);
    await new AuditMaintenance(database.db, testConfig()).sweep();
    expect((await audit.list()).map((row) => row.requestId)).toEqual(['current']);
    expect(
      await database.handle.query("SELECT to_regclass('invocations_m202001') AS expired"),
    ).toEqual([{ expired: null }]);
    expect(await database.handle.query('SELECT nonce FROM seen_nonces')).toEqual([
      { nonce: 'inside-skew' },
    ]);
  });
});
