import { describe, expect, it } from 'vitest';
import { decide, type GrantRecord, type AuthorizationRequest } from './decision.ts';

const now = new Date('2026-11-16T12:00:00.000Z');

function grant(overrides: Partial<GrantRecord> = {}): GrantRecord {
  return {
    grantId: 'grant-1',
    subject: 'user:alice',
    capabilityId: 'echo.echo',
    scopes: ['echo.read'],
    expiresAt: null,
    revokedAt: null,
    ...overrides,
  };
}

function request(overrides: Partial<AuthorizationRequest> = {}): AuthorizationRequest {
  return {
    subject: 'user:alice',
    capabilityId: 'echo.echo',
    requiredScopes: ['echo.read'],
    requestedScopes: [],
    now,
    ...overrides,
  };
}

describe('decide (default deny)', () => {
  it('allows when a grant covers the required scopes', () => {
    expect(decide([grant()], request())).toEqual({ allowed: true, grantId: 'grant-1' });
  });

  it('allows when neither the manifest nor the request needs a scope', () => {
    expect(
      decide([grant({ scopes: [] })], request({ requiredScopes: [], requestedScopes: [] })),
    ).toEqual({ allowed: true, grantId: 'grant-1' });
  });

  it('denies when there is no grant for the subject', () => {
    expect(decide([grant({ subject: 'user:bob' })], request())).toMatchObject({
      allowed: false,
      code: 'NO_GRANT',
    });
  });

  it('denies when the grant targets a different capability', () => {
    expect(decide([grant({ capabilityId: 'other.capability' })], request())).toMatchObject({
      allowed: false,
      code: 'NO_GRANT',
    });
  });

  it('denies when the only grant is revoked', () => {
    expect(decide([grant({ revokedAt: new Date('2026-11-15T00:00:00Z') })], request())).toEqual({
      allowed: false,
      code: 'GRANT_REVOKED',
      missingScopes: ['echo.read'],
      reason: 'every matching grant is revoked',
    });
  });

  it('denies when the only grant is expired', () => {
    expect(
      decide([grant({ expiresAt: new Date('2026-11-16T11:59:59.999Z') })], request()),
    ).toMatchObject({ allowed: false, code: 'GRANT_EXPIRED' });
  });

  it('treats expiresAt == now as expired', () => {
    expect(decide([grant({ expiresAt: now })], request())).toMatchObject({
      allowed: false,
      code: 'GRANT_EXPIRED',
    });
  });

  it('denies partial scope coverage', () => {
    expect(
      decide(
        [grant({ scopes: ['echo.read'] })],
        request({ requiredScopes: ['echo.read', 'echo.admin'] }),
      ),
    ).toEqual({
      allowed: false,
      code: 'SCOPE_INSUFFICIENT',
      missingScopes: ['echo.admin'],
      reason: 'grant does not cover every required and requested scope',
    });
  });

  it('denies when the caller asks for a scope the grant does not cover', () => {
    expect(
      decide([grant({ scopes: ['echo.read'] })], request({ requestedScopes: ['echo.write'] })),
    ).toMatchObject({ allowed: false, code: 'SCOPE_INSUFFICIENT', missingScopes: ['echo.write'] });
  });

  it('allows when one of several grants covers everything', () => {
    const decision = decide(
      [
        grant({ grantId: 'narrow', scopes: ['echo.read'] }),
        grant({ grantId: 'wide', scopes: ['echo.read', 'echo.admin'] }),
      ],
      request({ requiredScopes: ['echo.read', 'echo.admin'] }),
    );
    expect(decision).toEqual({ allowed: true, grantId: 'wide' });
  });

  it('prefers the grant with the smallest shortfall', () => {
    const decision = decide(
      [
        grant({ grantId: 'a', scopes: ['echo.read'] }),
        grant({ grantId: 'b', scopes: ['echo.read', 'echo.admin'] }),
      ],
      request({ requiredScopes: ['echo.read', 'echo.admin', 'echo.write'] }),
    );
    expect(decision).toMatchObject({
      allowed: false,
      code: 'SCOPE_INSUFFICIENT',
      missingScopes: ['echo.write'],
    });
  });

  it('ignores revoked grants when an active one exists', () => {
    const decision = decide(
      [
        grant({ grantId: 'revoked', revokedAt: new Date('2026-11-15T00:00:00Z') }),
        grant({ grantId: 'active' }),
      ],
      request(),
    );
    expect(decision).toEqual({ allowed: true, grantId: 'active' });
  });

  it('reports revocation ahead of expiry when both apply', () => {
    expect(
      decide(
        [
          grant({ grantId: 'revoked', revokedAt: new Date('2026-11-15T00:00:00Z') }),
          grant({ grantId: 'expired', expiresAt: new Date('2026-11-15T00:00:00Z') }),
        ],
        request(),
      ),
    ).toMatchObject({ allowed: false, code: 'GRANT_REVOKED' });
  });

  it('never widens scope through scope order or duplicates', () => {
    expect(
      decide(
        [grant({ scopes: ['echo.read', 'echo.read'] })],
        request({ requiredScopes: ['echo.read'], requestedScopes: ['echo.read'] }),
      ),
    ).toEqual({ allowed: true, grantId: 'grant-1' });
  });
});
