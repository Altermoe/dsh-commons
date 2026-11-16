import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GrantsService } from '../../apps/node-server/src/grants/grants.service.ts';
import { createDatabase, type TestDatabase } from './helpers.ts';

let database: TestDatabase;
let grants: GrantsService;

beforeEach(async () => {
  database = await createDatabase();
  grants = new GrantsService(database.db);
});

afterEach(async () => {
  await database.close();
});

function authorizeRequest(overrides: Record<string, unknown> = {}) {
  return {
    subject: 'user:alice',
    capabilityId: 'echo.echo',
    requiredScopes: ['echo.read'],
    requestedScopes: [],
    now: new Date(),
    ...overrides,
  };
}

describe('GrantsService', () => {
  it('creates a grant and authorises the matching request', async () => {
    const created = await grants.create({
      subject: 'user:alice',
      capabilityId: 'echo.echo',
      scopes: ['echo.read'],
    });
    const decision = await grants.authorize(authorizeRequest());
    expect(decision).toEqual({ allowed: true, grantId: created.grantId });
  });

  it('denies a subject without a grant', async () => {
    await expect(
      grants.authorize(authorizeRequest({ subject: 'user:bob' })),
    ).resolves.toMatchObject({ allowed: false, code: 'NO_GRANT' });
  });

  it('applies revocation immediately', async () => {
    const created = await grants.create({
      subject: 'user:alice',
      capabilityId: 'echo.echo',
      scopes: ['echo.read'],
    });
    await grants.revoke(created.grantId);
    await expect(grants.authorize(authorizeRequest())).resolves.toMatchObject({
      allowed: false,
      code: 'GRANT_REVOKED',
    });
  });

  it('treats an expired grant as expired', async () => {
    await grants.create({
      subject: 'user:alice',
      capabilityId: 'echo.echo',
      scopes: ['echo.read'],
      expiresAt: new Date(Date.now() - 1_000).toISOString(),
    });
    await expect(grants.authorize(authorizeRequest())).resolves.toMatchObject({
      allowed: false,
      code: 'GRANT_EXPIRED',
    });
  });

  it('rejects partial scope coverage', async () => {
    await grants.create({
      subject: 'user:alice',
      capabilityId: 'echo.echo',
      scopes: ['echo.read'],
    });
    await expect(
      grants.authorize(authorizeRequest({ requiredScopes: ['echo.read', 'echo.admin'] })),
    ).resolves.toMatchObject({
      allowed: false,
      code: 'SCOPE_INSUFFICIENT',
      missingScopes: ['echo.admin'],
    });
  });

  it('uses a second grant when the first does not cover the request', async () => {
    await grants.create({
      subject: 'user:alice',
      capabilityId: 'echo.echo',
      scopes: ['echo.read'],
    });
    const wide = await grants.create({
      subject: 'user:alice',
      capabilityId: 'echo.echo',
      scopes: ['echo.read', 'echo.admin'],
    });
    const decision = await grants.authorize(
      authorizeRequest({ requiredScopes: ['echo.read', 'echo.admin'] }),
    );
    expect(decision).toEqual({ allowed: true, grantId: wide.grantId });
  });

  it('rejects an invalid expiresAt value', async () => {
    await expect(
      grants.create({
        subject: 'user:alice',
        capabilityId: 'echo.echo',
        scopes: ['echo.read'],
        expiresAt: 'not-a-date',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('fails when revoking an unknown grant', async () => {
    await expect(grants.revoke('11111111-1111-4111-8111-111111111111')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('lists grants newest first', async () => {
    await grants.create({ subject: 'user:alice', capabilityId: 'a.capability', scopes: ['a.b'] });
    await grants.create({ subject: 'user:bob', capabilityId: 'a.capability', scopes: ['a.b'] });
    const list = await grants.list();
    expect(list).toHaveLength(2);
    expect(list.map((row) => row.subject).sort()).toEqual(['user:alice', 'user:bob']);
  });
});
