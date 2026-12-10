import { Module, type DynamicModule } from '@nestjs/common';
import { AuditModule } from './audit/audit.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { CommunityModule } from './community/community.module.js';
import { SubjectController } from './common/subject.controller.js';
import { AppConfigModule } from './config/config.module.js';
import type { AppConfig } from './config/env.js';
import { DbModule } from './db/db.module.js';
import { GrantsModule } from './grants/grants.module.js';
import { HealthModule } from './health/health.module.js';
import { IdentityModule } from './identity/identity.module.js';
import { ImModule } from './im/im.module.js';
import { InvocationsModule } from './invocations/invocations.module.js';
import { PeersModule } from './peers/peers.module.js';
import { ProvidersModule } from './providers/providers.module.js';
import { NodeRootAdminModule } from './root-admin/root-admin.module.js';

@Module({})
export class AppModule {
  /** Every runtime (server, tests, CLI) supplies its own config; nothing is global state. */
  static forRoot(config: AppConfig, pgliteTemplate?: Blob): DynamicModule {
    return {
      module: AppModule,
      controllers: config.iam ? [SubjectController] : [],
      imports: [
        AppConfigModule.forRoot(config),
        DbModule.forRoot(pgliteTemplate),
        IdentityModule,
        NodeRootAdminModule,
        ProvidersModule,
        CatalogModule,
        GrantsModule,
        PeersModule,
        AuditModule,
        InvocationsModule,
        ImModule,
        HealthModule,
        ...(config.community ? [CommunityModule] : []),
      ],
    };
  }
}
