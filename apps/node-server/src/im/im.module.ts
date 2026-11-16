import { InMemoryImAdapter, MatrixImAdapter, type ImAdapter } from '@dsh-commons/im-adapter';
import { Module } from '@nestjs/common';
import type { AppConfig } from '../config/env.js';
import { APP_CONFIG, IM_ADAPTER } from '../common/tokens.js';
import { PeersModule } from '../peers/peers.module.js';
import { ImController } from './im.controller.js';
import { ChannelCatalogService } from './channel-catalog.service.js';

export function createImAdapter(config: AppConfig): ImAdapter {
  if (config.im.driver === 'matrix' && config.im.matrix) {
    return new MatrixImAdapter({
      homeserver: config.im.matrix.homeserver,
      accessToken: config.im.matrix.accessToken,
    });
  }
  return new InMemoryImAdapter();
}

@Module({
  imports: [PeersModule],
  controllers: [ImController],
  providers: [
    {
      provide: IM_ADAPTER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): ImAdapter => createImAdapter(config),
    },
    ChannelCatalogService,
  ],
  exports: [IM_ADAPTER],
})
export class ImModule {}
