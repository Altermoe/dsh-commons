import { DshError, subjectSchema } from '@dsh-commons/protocol';
import { Inject, Injectable } from '@nestjs/common';
import { createLocalJWKSet, jwtVerify } from 'jose';
import type { AppConfig } from '../config/env.js';
import { APP_CONFIG } from './tokens.js';

@Injectable()
export class NodeIam {
  private readonly settings: AppConfig['iam'];
  private readonly keySet: ReturnType<typeof createLocalJWKSet> | undefined;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.settings = config.iam;
    if (config.iam) this.keySet = createLocalJWKSet(config.iam.jwks);
  }

  get enabled() {
    return this.settings !== undefined;
  }

  async authorize(header: string | undefined, scope: 'dsh.admin' | 'dsh.read'): Promise<string> {
    const token = /^Bearer ([a-zA-Z0-9._-]{1,8192})$/i.exec(header ?? '')?.[1];
    const invalid = new DshError('UNAUTHENTICATED', 'A valid node IAM access token is required');
    if (!this.settings || !this.keySet || !token) throw invalid;
    const claims = await jwtVerify(token, this.keySet, {
      issuer: this.settings.issuer,
      audience: this.settings.audience,
      algorithms: ['RS256', 'ES256', 'EdDSA'],
      requiredClaims: ['sub', 'iat', 'exp'],
      clockTolerance: 5,
      maxTokenAge: '15 minutes',
    }).catch(() => {
      throw invalid;
    });
    const { sub, exp, iat, scope: permissions } = claims.payload;
    const identity = subjectSchema.safeParse(`user:${sub ?? ''}`);
    if (
      !identity.success ||
      exp === undefined ||
      iat === undefined ||
      exp - iat > 900 ||
      exp <= iat
    )
      throw invalid;
    if (typeof permissions !== 'string' || !permissions.split(' ').includes(scope)) {
      throw new DshError('FORBIDDEN', 'The IAM access token lacks the required scope');
    }
    return identity.data;
  }
}
