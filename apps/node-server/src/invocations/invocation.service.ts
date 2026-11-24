import { DshError, type JsonValue } from '@dsh-commons/protocol';
import { Inject, Injectable } from '@nestjs/common';
import { AuditService, type AuditOutcome } from '../audit/audit.service.js';
import { APP_CONFIG } from '../common/tokens.js';
import type { AppConfig } from '../config/env.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { GrantsService } from '../grants/grants.service.js';
import { ProviderRegistry } from '../providers/provider.registry.js';
import type { CapabilityProvider, ProviderResult } from '../providers/provider.js';
import type { InvocationContext, InvocationResponse } from './invocation.types.js';
import { NonceService } from './nonce.service.js';
import { InvocationAdmission } from './admission.service.js';

@Injectable()
export class InvocationService {
  constructor(
    private readonly catalog: CatalogService,
    private readonly grants: GrantsService,
    private readonly providers: ProviderRegistry,
    private readonly nonces: NonceService,
    private readonly audit: AuditService,
    private readonly admission: InvocationAdmission,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async invoke(context: InvocationContext): Promise<InvocationResponse> {
    const { payload, peer, requestHash, startedAt } = context;
    let allowed = false;

    try {
      await this.nonces.consume({
        issuer: payload.issuer,
        nonce: payload.nonce,
        requestId: payload.requestId,
        expiresAt: new Date(payload.expiresAt),
      });

      if (peer.trustLevel !== 'invoke') {
        throw new DshError(
          'PEER_TRUST_INSUFFICIENT',
          'this peer may read the catalog but may not invoke capabilities',
        );
      }

      const capability = await this.catalog.resolve(
        payload.capability.id,
        payload.capability.version,
      );

      const decision = await this.grants.authorize({
        subject: payload.subject,
        capabilityId: payload.capability.id,
        requiredScopes: capability.manifest.requiredScopes,
        requestedScopes: payload.scopes,
        now: new Date(),
      });
      if (!decision.allowed) {
        throw new DshError(decision.code, decision.reason, {
          missingScopes: decision.missingScopes,
        });
      }
      await this.admission.reserve(payload.issuer, payload.capability.id);
      allowed = true;

      const provider = this.providers.get(capability.providerId);
      if (!provider) {
        throw new DshError('PROVIDER_ERROR', `provider ${capability.providerId} is not registered`);
      }

      const result = await this.runProvider(provider, context);
      const durationMs = Date.now() - startedAt;
      await this.audit.record({
        requestId: payload.requestId,
        issuer: payload.issuer,
        audience: payload.audience,
        capabilityId: payload.capability.id,
        capabilityVersion: payload.capability.version,
        subject: payload.subject,
        scopes: payload.scopes,
        requestHash,
        decision: 'allowed',
        outcome: 'succeeded',
        httpStatus: 200,
        durationMs,
        ...(result.summary === undefined ? {} : { resultSummary: result.summary }),
      });

      return {
        requestId: payload.requestId,
        capability: { id: payload.capability.id, version: payload.capability.version },
        providerId: provider.id,
        status: 'succeeded',
        output: result.output,
        durationMs,
      };
    } catch (error) {
      const dshError =
        error instanceof DshError ? error : new DshError('INTERNAL_ERROR', 'internal error');
      const outcome = classifyOutcome(dshError, allowed);
      await this.audit.record({
        requestId: payload.requestId,
        issuer: payload.issuer,
        audience: payload.audience,
        capabilityId: payload.capability.id,
        capabilityVersion: payload.capability.version,
        subject: payload.subject,
        scopes: payload.scopes,
        requestHash,
        decision: allowed ? 'allowed' : 'denied',
        outcome,
        errorCode: dshError.code,
        httpStatus: dshError.httpStatus,
        durationMs: Date.now() - startedAt,
      });
      throw dshError;
    }
  }

  private async runProvider(
    provider: CapabilityProvider,
    context: InvocationContext,
  ): Promise<ProviderResult> {
    const { payload } = context;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.config.providerTimeoutMs);

    try {
      const invocation = {
        capabilityId: payload.capability.id,
        capabilityVersion: payload.capability.version,
        subject: payload.subject,
        scopes: payload.scopes,
        input: payload.input as JsonValue,
        requestId: payload.requestId,
        signal: controller.signal,
        ...(payload.idempotencyKey === undefined ? {} : { idempotencyKey: payload.idempotencyKey }),
      };
      return await provider.invoke(invocation);
    } catch (error) {
      if (timedOut) {
        throw new DshError(
          'PROVIDER_TIMEOUT',
          `provider ${provider.id} exceeded the ${this.config.providerTimeoutMs}ms budget`,
        );
      }
      if (error instanceof DshError) throw error;
      throw new DshError('PROVIDER_ERROR', `provider ${provider.id} failed`);
    } finally {
      clearTimeout(timer);
    }
  }
}

function classifyOutcome(error: DshError, allowed: boolean): AuditOutcome {
  if (error.code === 'PROVIDER_TIMEOUT') return 'timed_out';
  if (allowed) return 'failed';
  return 'rejected';
}
