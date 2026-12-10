import { Global, Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { NodeRootAdminController } from './root-admin.controller.js';
import { NodeRootAdminService } from './root-admin.service.js';

@Global()
@Module({
  imports: [IdentityModule],
  controllers: [NodeRootAdminController],
  providers: [NodeRootAdminService],
  exports: [NodeRootAdminService],
})
export class NodeRootAdminModule {}
