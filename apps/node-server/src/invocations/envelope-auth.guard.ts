import {
  checkValidityWindow,
  DshError,
  envelopeRequestHash,
  invocationEnvelopeSchema,
  isSupportedProtocolVersion,
  sha256Hex,
  verifyCanonical,
  type Ed25519PublicJwk,
  type ErrorCode,
} from '@dsh-commons/protocol';
import { CanActivate, Inject, Injectable, type ExecutionContext } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { APP_CONFIG } from '../common/tokens.js';
import type { AppConfig } from '../config/env.js';
import { IdentityService } from '../identity/identity.service.js';
import { PeersService } from '../peers/peers.service.js';
import type { DshRequest } from './invocation.types.js';

/**
 * Authentication runs before any capability lookup, so an unauthenticated
 * caller cannot learn whether a capability exists.
 */
@Injectable()
export class EnvelopeAuthGuard implements CanActivate {
  constructor(
    private readonly peers: PeersService,
    private readonly identity: IdentityService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<DshRequest>();
    const parsed = invocationEnvelopeSchema.safeParse(request.body);
    if (!parsed.success) {
      await this.audit.record({
        requestId: 'unparsed',
        scopes: [],
        requestHash: sha256Hex(JSON.stringify(request.body ?? null)),
        decision: 'denied',
        outcome: 'rejected',
        errorCode: 'BAD_REQUEST',
        httpStatus: 400,
        durationMs: 0,
      });
      throw new DshError('BAD_REQUEST', 'invalid invocation envelope', {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.map(String).join('.'),
          message: issue.message,
        })),
      });
    }

    const { payload, signature } = parsed.data;
    const startedAt = Date.now();
    const requestHash = envelopeRequestHash(payload);

    const reject = async (code: ErrorCode, message: string): Promise<DshError> => {
      const error = new DshError(code, message);
      await this.audit.record({
        requestId: payload.requestId,
        issuer: payload.issuer,
        audience: payload.audience,
        capabilityId: payload.capability.id,
        capabilityVersion: payload.capability.version,
        subject: payload.subject,
        scopes: payload.scopes,
        requestHash,
        decision: 'denied',
        outcome: 'rejected',
        errorCode: code,
        httpStatus: error.httpStatus,
        durationMs: Date.now() - startedAt,
      });
      return error;
    };

    const peer = await this.peers.findActive(payload.issuer);
    if (!peer) {
      throw await reject('UNKNOWN_ISSUER', 'the issuer is not a trusted peer of this node');
    }

    const signatureResult = await verifyCanonical(
      payload,
      signature,
      peer.publicKey as unknown as Ed25519PublicJwk,
    );
    if (!signatureResult.ok) {
      throw await reject('SIGNATURE_INVALID', 'the envelope signature is not valid');
    }

    if (!isSupportedProtocolVersion(payload.protocolVersion)) {
      throw await reject(
        'PROTOCOL_VERSION_UNSUPPORTED',
        `protocol version ${payload.protocolVersion} is not supported`,
      );
    }

    if (payload.audience !== this.identity.nodeId) {
      throw await reject('AUDIENCE_MISMATCH', 'the envelope is addressed to a different node');
    }

    const window = checkValidityWindow(payload, new Date(), this.config.clockSkewMs);
    if (!window.ok) {
      throw await reject(
        window.code,
        window.code === 'ENVELOPE_EXPIRED'
          ? 'the envelope has expired'
          : 'the envelope is not valid yet',
      );
    }

    request.dsh = {
      payload,
      peer: {
        nodeId: peer.nodeId,
        name: peer.name,
        endpoint: peer.endpoint,
        trustLevel: peer.trustLevel,
        publicKeyJwk: peer.publicKey as unknown as Ed25519PublicJwk,
      },
      requestHash,
      startedAt,
    };
    return true;
  }
}
