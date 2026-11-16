import type { ErrorCode } from '@dsh-commons/protocol';

export interface GrantRecord {
  grantId: string;
  subject: string;
  capabilityId: string;
  scopes: readonly string[];
  expiresAt: Date | null;
  revokedAt: Date | null;
}

export interface AuthorizationRequest {
  subject: string;
  capabilityId: string;
  requiredScopes: readonly string[];
  requestedScopes: readonly string[];
  now: Date;
}

export type AuthorizationFailureCode = Extract<
  ErrorCode,
  'NO_GRANT' | 'GRANT_REVOKED' | 'GRANT_EXPIRED' | 'SCOPE_INSUFFICIENT'
>;

export type AuthorizationDecision =
  | { allowed: true; grantId: string }
  | { allowed: false; code: AuthorizationFailureCode; missingScopes: string[]; reason: string };

/**
 * Pure authorization decision. Default deny; a grant must (1) target the same
 * subject, (2) target the exact capability, (3) be active, and (4) cover both
 * the manifest's required scopes and every scope the caller asked for.
 *
 * Partial scope coverage never passes.
 */
export function decide(
  grants: readonly GrantRecord[],
  request: AuthorizationRequest,
): AuthorizationDecision {
  const effectiveScopes = unique([...request.requiredScopes, ...request.requestedScopes]);
  const candidates = grants.filter(
    (grant) => grant.subject === request.subject && grant.capabilityId === request.capabilityId,
  );

  if (candidates.length === 0) {
    return {
      allowed: false,
      code: 'NO_GRANT',
      missingScopes: effectiveScopes,
      reason: `no grant for ${request.subject} on ${request.capabilityId}`,
    };
  }

  const nowMs = request.now.getTime();
  const active = candidates.filter(
    (grant) =>
      grant.revokedAt === null && (grant.expiresAt === null || grant.expiresAt.getTime() > nowMs),
  );

  if (active.length === 0) {
    const revoked = candidates.some((grant) => grant.revokedAt !== null);
    return revoked
      ? {
          allowed: false,
          code: 'GRANT_REVOKED',
          missingScopes: effectiveScopes,
          reason: 'every matching grant is revoked',
        }
      : {
          allowed: false,
          code: 'GRANT_EXPIRED',
          missingScopes: effectiveScopes,
          reason: 'every matching grant is expired',
        };
  }

  let bestMissing = effectiveScopes;
  for (const grant of active) {
    const granted = new Set(grant.scopes);
    const missing = effectiveScopes.filter((scope) => !granted.has(scope));
    if (missing.length === 0) {
      return { allowed: true, grantId: grant.grantId };
    }
    if (missing.length < bestMissing.length) bestMissing = missing;
  }

  return {
    allowed: false,
    code: 'SCOPE_INSUFFICIENT',
    missingScopes: bestMissing,
    reason: 'grant does not cover every required and requested scope',
  };
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}
