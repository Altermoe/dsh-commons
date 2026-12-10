import { createHmac } from 'node:crypto';
import {
  constantTimeEqual,
  DshError,
  nodeRootCredentialSchema,
  sha256Hex,
  type NodeRootAdminClaim,
  type NodeRootAdminStatus,
} from '@dsh-commons/protocol';
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { APP_CONFIG } from '../common/tokens.js';
import type { AppConfig } from '../config/env.js';
import { DbService, type Database } from '../db/db.service.js';
import { nodeRootAdmins } from '../db/schema.js';
import { IdentityService } from '../identity/identity.service.js';

function matches(provided: string, expected: string): boolean {
  return constantTimeEqual(Buffer.from(provided, 'utf8'), Buffer.from(expected, 'utf8'));
}

@Injectable()
export class NodeRootAdminService implements OnApplicationBootstrap {
  private readonly logger = new Logger(NodeRootAdminService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly database: DbService,
    private readonly identity: IdentityService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.enabled || (await this.claimedDigest())) return;
    const origin = this.config.publicBaseUrl && new URL(this.config.publicBaseUrl).origin;
    const address = origin && origin !== 'null' ? ` · ${origin}` : '';
    this.logger.log(
      `节点 ${this.identity.nodeId}${address} 等待领取 root 管理员。\n` +
        '在 Commons 打开「我的 → 节点管理」，选择此节点，进入「领取 root 管理员」。\n' +
        '将下一行的完整凭证粘贴到「领取凭证」，再点击「领取 root 管理员」。请勿分享或公开此凭证。\n' +
        this.setupCode(),
    );
  }

  async status(credential?: string): Promise<NodeRootAdminStatus> {
    const nodeId = this.identity.nodeId;
    if (!this.enabled) return { nodeId, state: 'unavailable', administrator: false };
    const digest = await this.claimedDigest();
    if (!digest) return { nodeId, state: 'available', administrator: false };
    const parsed = nodeRootCredentialSchema.safeParse(credential);
    return {
      nodeId,
      state: 'claimed',
      administrator: parsed.success && matches(sha256Hex(parsed.data), digest),
    };
  }

  async authorizes(credential: string, db?: Pick<Database, 'select'>): Promise<boolean> {
    if (!this.enabled || !nodeRootCredentialSchema.safeParse(credential).success) return false;
    const digest = await this.claimedDigest(db);
    return digest !== undefined && matches(sha256Hex(credential), digest);
  }

  async claim(input: NodeRootAdminClaim): Promise<NodeRootAdminStatus> {
    const nodeId = this.identity.nodeId;
    if (!this.enabled) {
      throw new DshError(
        'NODE_ROOT_CLAIM_UNAVAILABLE',
        'Root administrator setup is disabled. Ask the node operator to check its administrator settings.',
      );
    }
    if (input.nodeId !== nodeId) {
      throw new DshError(
        'AUDIENCE_MISMATCH',
        'The selected node has changed. Verify its address, then reopen its panel before trying again.',
      );
    }
    if (!matches(input.setupCode, this.setupCode())) {
      throw new DshError(
        'UNAUTHENTICATED',
        'The setup code was rejected. Copy the full setup code from the logs for this node and try again.',
      );
    }
    const credentialDigest = sha256Hex(input.credential);
    const [created] = await this.database.db
      .insert(nodeRootAdmins)
      .values({ nodeId, credentialDigest })
      .onConflictDoNothing()
      .returning({ nodeId: nodeRootAdmins.nodeId });
    // A retry after a lost response can confirm the same credential. The conflict
    // path always reads the committed winner, so concurrent claims cannot replace it.
    if (!created && !(await this.authorizes(input.credential))) {
      throw new DshError(
        'NODE_ROOT_ALREADY_CLAIMED',
        'This node already has a root administrator. Ask the node operator to check who manages this node.',
      );
    }
    return { nodeId, state: 'claimed', administrator: true };
  }

  private get enabled(): boolean {
    return this.config.rootAdminClaimEnabled && !this.config.iam;
  }

  private setupCode(): string {
    const proof = createHmac('sha256', Buffer.from(this.identity.privateKeyJwk.d, 'base64url'))
      .update('dsh:node-root-admin:setup:v1')
      .digest('base64url');
    return `dsh-setup-${proof}`;
  }

  private async claimedDigest(
    db: Pick<Database, 'select'> = this.database.db,
  ): Promise<string | undefined> {
    const [record] = await db
      .select({ digest: nodeRootAdmins.credentialDigest })
      .from(nodeRootAdmins)
      .where(eq(nodeRootAdmins.nodeId, this.identity.nodeId));
    return record?.digest;
  }
}
