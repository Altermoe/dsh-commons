import { canonicalJson, DshError, type NodeSettings } from '@dsh-commons/protocol';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { APP_CONFIG } from '../common/tokens.js';
import type { AppConfig } from '../config/env.js';
import { DbService, type Database } from '../db/db.service.js';
import { nodeSettings } from '../db/schema.js';
import { IdentityService } from './identity.service.js';

type StoredSettings = { revision: number; settings: NodeSettings };

@Injectable()
export class NodeSettingsService {
  constructor(
    private readonly database: DbService,
    private readonly identity: IdentityService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async read(database: Pick<Database, 'execute'> = this.database.db): Promise<StoredSettings> {
    const result = await database.execute<{ revision: string; settings: NodeSettings }>(
      sql`SELECT revision::text AS revision, settings FROM ${nodeSettings} WHERE node_id = ${this.identity.nodeId}`,
    );
    const stored = result.rows[0];
    return {
      revision: Number(stored?.revision ?? 0),
      settings: {
        nodeName: this.config.nodeName.trim() ? this.config.nodeName : 'dsh-node',
        logMaxSizeMb: 0,
        logRetentionDays: this.config.auditRetentionDays,
        uploadMaxSizeMb: 0,
        chatRetentionDays: 0,
        ...stored?.settings,
      },
    };
  }

  async replace(revision: number, settings: NodeSettings): Promise<StoredSettings> {
    const db = this.database.db;
    const nodeId = this.identity.nodeId;
    const nextRevision = revision + 1;
    const updated =
      revision === 0
        ? await db
            .insert(nodeSettings)
            .values({ nodeId, revision: nextRevision, settings })
            .onConflictDoNothing()
            .returning({ revision: nodeSettings.revision })
        : await db
            .update(nodeSettings)
            .set({ revision: nextRevision, settings })
            .where(and(eq(nodeSettings.nodeId, nodeId), eq(nodeSettings.revision, revision)))
            .returning({ revision: nodeSettings.revision });
    if (updated.length) return { revision: nextRevision, settings };

    // If the client lost the response, confirm a retry of the write that won.
    const current = await this.read();
    if (
      current.revision === nextRevision &&
      canonicalJson(current.settings) === canonicalJson(settings)
    ) {
      return current;
    }
    throw new DshError(
      'NODE_SETTINGS_CONFLICT',
      'The node settings changed after you opened them. Reload the settings, review the current values and apply your changes again.',
    );
  }

  uploadLimitBytes(settings: NodeSettings): number | undefined {
    if (!this.config.community || !this.config.s3) return undefined;
    const deploymentLimit = this.config.s3.maxBytes;
    return settings.uploadMaxSizeMb === 0
      ? deploymentLimit
      : Math.min(settings.uploadMaxSizeMb * 1_048_576, deploymentLimit);
  }
}
