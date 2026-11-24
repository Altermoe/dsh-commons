import { Module } from '@nestjs/common';
import { AuditController } from './audit.controller.js';
import { AuditService } from './audit.service.js';
import { AuditMaintenance } from './maintenance.js';

@Module({
  controllers: [AuditController],
  providers: [AuditService, AuditMaintenance],
  exports: [AuditService],
})
export class AuditModule {}
