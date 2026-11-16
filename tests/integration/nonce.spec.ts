import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NonceService } from '../../apps/node-server/src/invocations/nonce.service.ts';
import { createDatabase, type TestDatabase } from './helpers.ts';

let database: TestDatabase;
let nonces: NonceService;

const issuer = `dsh:${'a'.repeat(43)}`;

beforeEach(async () => {
  database = await createDatabase();
  nonces = new NonceService(database.db);
});

afterEach(async () => {
  await database.close();
});

function claim(nonce: string, requestId = 'req-1', expiresInMs = 60_000) {
  return {
    issuer,
    nonce,
    requestId,
    expiresAt: new Date(Date.now() + expiresInMs),
  };
}

describe('NonceService', () => {
  it('accepts a nonce once', async () => {
    await nonces.consume(claim('nonce-000000000001'));
    expect(await nonces.hasSeen(issuer, 'nonce-000000000001')).toBe(true);
  });

  it('rejects a replayed nonce', async () => {
    await nonces.consume(claim('nonce-000000000002'));
    await expect(nonces.consume(claim('nonce-000000000002'))).rejects.toMatchObject({
      code: 'REPLAY_DETECTED',
    });
  });

  it('allows exactly one winner when the same nonce is claimed concurrently', async () => {
    const attempts = await Promise.allSettled(
      Array.from({ length: 6 }, (_, index) =>
        nonces.consume(claim('nonce-000000000003', `req-${index}`)),
      ),
    );
    const fulfilled = attempts.filter((attempt) => attempt.status === 'fulfilled');
    const rejected = attempts.filter((attempt) => attempt.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(5);
    for (const attempt of rejected) {
      expect((attempt as PromiseRejectedResult).reason).toMatchObject({
        code: 'REPLAY_DETECTED',
      });
    }
  });

  it('scopes nonces per issuer', async () => {
    await nonces.consume(claim('nonce-000000000004'));
    await expect(
      nonces.consume({ ...claim('nonce-000000000004'), issuer: `dsh:${'b'.repeat(43)}` }),
    ).resolves.toBeUndefined();
  });

  it('purges only expired nonces', async () => {
    await nonces.consume(claim('nonce-expired-00001', 'req-old', -1_000));
    await nonces.consume(claim('nonce-active-000001', 'req-new', 60_000));

    await nonces.purgeExpired(new Date());

    expect(await nonces.hasSeen(issuer, 'nonce-expired-00001')).toBe(false);
    expect(await nonces.hasSeen(issuer, 'nonce-active-000001')).toBe(true);
  });
});
