import { Module } from '@nestjs/common';
import { IdentityController } from './identity.controller.js';
import { IdentityService } from './identity.service.js';
import { NodeSettingsService } from './node-settings.service.js';

@Module({
  controllers: [IdentityController],
  providers: [IdentityService, NodeSettingsService],
  exports: [IdentityService, NodeSettingsService],
})
export class IdentityModule {}
