import { constantTimeEqual, DshError } from '@dsh-commons/protocol';
import { CanActivate, Inject, Injectable, Logger, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AppConfig } from '../config/env.js';
import { ADMIN_TOKEN_HEADER, APP_CONFIG } from './tokens.js';
import { NodeIam } from './node-iam.js';
import { NodeRootAdminService } from '../root-admin/root-admin.service.js';

@Injectable()
export class AdminTokenGuard implements CanActivate {
  private readonly log = new Logger(AdminTokenGuard.name);
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly iam: NodeIam,
    private readonly rootAdmin: NodeRootAdminService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    if (this.iam.enabled) {
      const actor = await this.iam.authorize(request.header('authorization'), 'dsh.admin');
      this.log.log({ actor, method: request.method, route: String(request.route?.path ?? '') });
      return true;
    }
    const provided = request.header(ADMIN_TOKEN_HEADER) ?? '';
    const expected = this.config.adminToken;
    const ok =
      provided.length > 0 &&
      provided.length === expected.length &&
      constantTimeEqual(Buffer.from(provided, 'utf8'), Buffer.from(expected, 'utf8'));
    if (!ok && !(await this.rootAdmin.authorizes(provided))) {
      throw new DshError(
        'UNAUTHENTICATED',
        'This node requires an administrator credential. Claim root access in Node management or ask the node operator to check your access.',
      );
    }
    return true;
  }
}
