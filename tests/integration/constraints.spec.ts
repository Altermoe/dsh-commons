import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isUniqueViolation } from '../../apps/node-server/src/db/db.service.ts';
import {
  capabilities,
  grants,
  peers,
  providers,
  seenNonces,
} from '../../apps/node-server/src/db/schema.ts';
import { createDatabase, testManifest, type TestDatabase } from './helpers.ts';

let database: TestDatabase;

beforeEach(async () => {
  database = await createDatabase();
  await database.db.db.insert(providers).values({ id: 'echo', kind: 'local' });
});

afterEach(async () => {
  await database.close();
});

describe('database constraints', () => {
  it('rejects a duplicate capability id@version', async () => {
    const manifest = testManifest();
    await database.db.db.insert(capabilities).values({
      id: manifest.id,
      version: manifest.version,
      providerId: 'echo',
      manifest,
      manifestHash: 'hash-1',
      publishedAt: new Date(manifest.publishedAt),
    });

    const duplicate = database.db.db.insert(capabilities).values({
      id: manifest.id,
      version: manifest.version,
      providerId: 'echo',
      manifest,
      manifestHash: 'hash-2',
      publishedAt: new Date(manifest.publishedAt),
    });

    await expect(duplicate).rejects.toSatisfy(isUniqueViolation);
  });

  it('rejects a capability referencing an unknown provider', async () => {
    const manifest = testManifest({ id: 'orphan.capability' });
    await expect(
      database.db.db.insert(capabilities).values({
        id: manifest.id,
        version: manifest.version,
        providerId: 'missing-provider',
        manifest,
        manifestHash: 'hash',
        publishedAt: new Date(manifest.publishedAt),
      }),
    ).rejects.toMatchObject({ cause: { code: '23503' } });
  });

  it('rejects an unknown capability status', async () => {
    const manifest = testManifest();
    await expect(
      database.db.db.insert(capabilities).values({
        id: manifest.id,
        version: manifest.version,
        providerId: 'echo',
        status: 'bogus',
        manifest,
        manifestHash: 'hash',
        publishedAt: new Date(manifest.publishedAt),
      }),
    ).rejects.toMatchObject({ cause: { code: '23514' } });
  });

  it('rejects an unknown peer trust level', async () => {
    await expect(
      database.db.db.insert(peers).values({
        nodeId: `dsh:${'a'.repeat(43)}`,
        name: 'bad',
        endpoint: 'http://127.0.0.1:1',
        publicKey: { kty: 'OKP', crv: 'Ed25519', x: 'x' },
        trustLevel: 'admin',
      }),
    ).rejects.toMatchObject({ cause: { code: '23514' } });
  });

  it('rejects a replayed nonce for the same issuer but allows another issuer', async () => {
    const expiresAt = new Date(Date.now() + 60_000);
    await database.db.db.insert(seenNonces).values({
      issuer: 'dsh:a',
      nonce: 'nonce-0000000000001',
      requestId: 'req-1',
      expiresAt,
    });

    await expect(
      database.db.db.insert(seenNonces).values({
        issuer: 'dsh:a',
        nonce: 'nonce-0000000000001',
        requestId: 'req-2',
        expiresAt,
      }),
    ).rejects.toSatisfy(isUniqueViolation);

    await expect(
      database.db.db.insert(seenNonces).values({
        issuer: 'dsh:b',
        nonce: 'nonce-0000000000001',
        requestId: 'req-3',
        expiresAt,
      }),
    ).resolves.toBeDefined();
  });

  it('round-trips the grant scope array', async () => {
    const inserted = await database.db.db
      .insert(grants)
      .values({
        grantId: '11111111-1111-4111-8111-111111111111',
        subject: 'user:alice',
        capabilityId: 'echo.echo',
        scopes: ['echo.read', 'echo.admin'],
      })
      .returning();

    expect(inserted[0]?.scopes).toEqual(['echo.read', 'echo.admin']);

    const rows = await database.handle.query<{ scopes: string[] }>(
      'SELECT scopes FROM grants WHERE subject = $1',
      ['user:alice'],
    );
    expect(rows[0]?.scopes).toEqual(['echo.read', 'echo.admin']);
  });
});
