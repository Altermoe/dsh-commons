import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { CommunityAuth } from './auth.js';
import { CommunityController } from './controller.js';
import { CommunityEdgeController } from './edge.controller.js';
import { CommunityGovernanceController } from './governance.controller.js';
import { CommunityGovernanceService } from './governance.js';
import { CommunityMatrix } from './matrix.js';
import { CommunityMedia } from './media.js';
import { CommunityOperations } from './operations.js';
import { CommunityOperatorGrantsController } from './operator-grants.controller.js';
import { CommunityRead } from './read.js';
import { CommunityDirectory } from './spaces.js';
import { CommunityWorker } from './worker.js';

@Module({
  imports: [IdentityModule],
  controllers: [
    CommunityController,
    CommunityEdgeController,
    CommunityGovernanceController,
    CommunityOperatorGrantsController,
  ],
  providers: [
    CommunityAuth,
    CommunityDirectory,
    CommunityGovernanceService,
    CommunityMatrix,
    CommunityMedia,
    CommunityOperations,
    CommunityRead,
    CommunityWorker,
  ],
})
export class CommunityModule {}
