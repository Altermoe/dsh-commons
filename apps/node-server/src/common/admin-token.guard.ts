import { constantTimeEqual, DshError } from '@dsh-commons/protocol';
import { CanActivate, Inject, Injectable, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AppConfig } from '../config/env.js';
import { APP_CONFIG } from './tokens.js';

export const ADMIN_TOKEN_HEADER = 'x-dsh-admin-token';

/** Operator endpoints are protected by a shared token (P0; replaced by real IAM later). */
@Injectable()
export class AdminTokenGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const provided = request.header(ADMIN_TOKEN_HEADER) ?? '';
    const expected = this.config.adminToken;
    const ok =
      provided.length > 0 &&
      provided.length === expected.length &&
      constantTimeEqual(Buffer.from(provided, 'utf8'), Buffer.from(expected, 'utf8'));
    if (!ok) {
      throw new DshError('UNAUTHENTICATED', 'a valid admin token is required');
    }
    return true;
  }
}
