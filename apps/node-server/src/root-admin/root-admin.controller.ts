import {
  DshError,
  nodeRootAdminClaimSchema,
  nodeRootAdminPath,
  type NodeRootAdminStatus,
} from '@dsh-commons/protocol';
import { Body, Controller, Get, Header, Headers, HttpCode, Post } from '@nestjs/common';
import { ADMIN_TOKEN_HEADER } from '../common/tokens.js';
import { NodeRootAdminService } from './root-admin.service.js';

@Controller(nodeRootAdminPath)
export class NodeRootAdminController {
  constructor(private readonly rootAdmin: NodeRootAdminService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  status(@Headers(ADMIN_TOKEN_HEADER) credential?: string): Promise<NodeRootAdminStatus> {
    return this.rootAdmin.status(credential);
  }

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  claim(@Body() body: unknown): Promise<NodeRootAdminStatus> {
    const claim = nodeRootAdminClaimSchema.safeParse(body);
    if (!claim.success) {
      throw new DshError(
        'BAD_REQUEST',
        'The claim is incomplete or malformed. Reopen the node panel and paste the full setup code from this node’s container logs.',
      );
    }
    return this.rootAdmin.claim(claim.data);
  }
}
