import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { GrantsModule } from '../grants/grants.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { PeersModule } from '../peers/peers.module.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { EnvelopeAuthGuard } from './envelope-auth.guard.js';
import { InvocationController } from './invocation.controller.js';
import { InvocationService } from './invocation.service.js';
import { NonceService } from './nonce.service.js';
import { InvocationAdmission } from './admission.service.js';

@Module({
  imports: [AuditModule, CatalogModule, GrantsModule, IdentityModule, PeersModule, ProvidersModule],
  controllers: [InvocationController],
  providers: [InvocationService, NonceService, EnvelopeAuthGuard, InvocationAdmission],
  exports: [InvocationService],
})
export class InvocationsModule {}
