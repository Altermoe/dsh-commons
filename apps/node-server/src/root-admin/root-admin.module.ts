import { Global, Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { NodeSettingsController } from './node-settings.controller.js';
import { NodeRootAdminController } from './root-admin.controller.js';
import { NodeRootAdminService } from './root-admin.service.js';

@Global()
@Module({
  imports: [IdentityModule],
  controllers: [NodeRootAdminController, NodeSettingsController],
  providers: [NodeRootAdminService],
  exports: [NodeRootAdminService],
})
export class NodeRootAdminModule {}
