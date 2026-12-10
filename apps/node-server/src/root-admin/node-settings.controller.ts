import {
  DshError,
  nodeSettingsPath,
  nodeSettingsPayloadSchema,
  type NodeSettings,
  type NodeSettingsResponse,
} from '@dsh-commons/protocol';
import { Body, Controller, Get, Header, Put, UseGuards } from '@nestjs/common';
import { AdminTokenGuard } from '../common/admin-token.guard.js';
import { IdentityService } from '../identity/identity.service.js';
import { NodeSettingsService } from '../identity/node-settings.service.js';

@Controller(nodeSettingsPath)
@UseGuards(AdminTokenGuard)
export class NodeSettingsController {
  constructor(
    private readonly identity: IdentityService,
    private readonly nodeSettings: NodeSettingsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async read(): Promise<NodeSettingsResponse> {
    const { revision, settings } = await this.nodeSettings.read();
    return this.response(revision, settings);
  }

  @Put()
  @Header('Cache-Control', 'no-store')
  async replace(@Body() body: unknown): Promise<NodeSettingsResponse> {
    const parsed = nodeSettingsPayloadSchema.safeParse(body);
    if (!parsed.success) {
      throw new DshError(
        'BAD_REQUEST',
        'The node settings are invalid. Reopen Node management and check the allowed values before saving again.',
        { fields: parsed.error.issues.map((issue) => issue.path.map(String).join('.')) },
      );
    }
    if (parsed.data.nodeId !== this.identity.nodeId) {
      throw new DshError(
        'AUDIENCE_MISMATCH',
        'The selected node has changed. Verify its address and reopen Node management before saving.',
      );
    }
    const { revision, settings } = await this.nodeSettings.replace(
      parsed.data.revision,
      parsed.data.settings,
    );
    return this.response(revision, settings);
  }

  private response(revision: number, settings: NodeSettings): NodeSettingsResponse {
    const uploadLimitBytes = this.nodeSettings.uploadLimitBytes(settings);
    return {
      nodeId: this.identity.nodeId,
      revision,
      settings,
      ...(uploadLimitBytes === undefined ? {} : { uploadLimitBytes }),
    };
  }
}
