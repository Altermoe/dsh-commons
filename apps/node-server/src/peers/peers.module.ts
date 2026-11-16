import { Module } from '@nestjs/common';
import { PeersController, RemoteCatalogController } from './peers.controller.js';
import { PeersService } from './peers.service.js';
import { RemoteCatalogService } from './remote-catalog.service.js';

@Module({
  controllers: [PeersController, RemoteCatalogController],
  providers: [PeersService, RemoteCatalogService],
  exports: [PeersService, RemoteCatalogService],
})
export class PeersModule {}
