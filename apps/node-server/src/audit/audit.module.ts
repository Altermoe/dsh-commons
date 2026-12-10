import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { AuditController } from './audit.controller.js';
import { AuditService } from './audit.service.js';
import { AuditMaintenance } from './maintenance.js';

@Module({
  imports: [IdentityModule],
  controllers: [AuditController],
  providers: [AuditService, AuditMaintenance],
  exports: [AuditService],
})
export class AuditModule {}
