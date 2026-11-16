import type { ImAdapter, ImMessage } from '@dsh-commons/im-adapter';
import { Inject, Injectable } from '@nestjs/common';
import type { CapabilityManifest, DroppedCatalogEntry } from '@dsh-commons/protocol';
import { IM_ADAPTER } from '../common/tokens.js';
import { RemoteCatalogService } from '../peers/remote-catalog.service.js';

export interface PublishCatalogResult {
  posted: ImMessage;
  entries: { id: string; version: string; title: string; requiredScopes: string[] }[];
  dropped: DroppedCatalogEntry[];
}

/**
 * One-way discovery only: a channel shows what a trusted node publishes.
 * Invocation authorisation stays entirely inside the capability plane.
 */
@Injectable()
export class ChannelCatalogService {
  constructor(
    @Inject(IM_ADAPTER) private readonly im: ImAdapter,
    private readonly remoteCatalog: RemoteCatalogService,
  ) {}

  async publishPeerCatalog(input: {
    channelId: string;
    peerNodeId: string;
  }): Promise<PublishCatalogResult> {
    const catalog = await this.remoteCatalog.fetchPeerCatalog(input.peerNodeId);
    const entries = catalog.entries.map((entry) => summaryOf(entry.manifest));

    const lines = [
      `Capability catalog from ${catalog.peer.name} (${catalog.peer.nodeId})`,
      ...entries.map(
        (entry) =>
          `• ${entry.title} — ${entry.id}@${entry.version} (scopes: ${
            entry.requiredScopes.length > 0 ? entry.requiredScopes.join(', ') : 'none'
          })`,
      ),
    ];
    if (catalog.dropped.length > 0) {
      lines.push(`⚠ ${catalog.dropped.length} entries were rejected by source verification`);
    }

    await this.im.ensureChannel(input.channelId);
    const posted = await this.im.postMessage(input.channelId, {
      body: lines.join('\n'),
      metadata: {
        'dsh.commons.catalog': {
          peerNodeId: catalog.peer.nodeId,
          entries,
        },
      },
    });

    return { posted, entries, dropped: catalog.dropped };
  }

  async messages(channelId: string): Promise<ImMessage[]> {
    return this.im.listMessages(channelId);
  }

  async members(channelId: string): Promise<string[]> {
    return this.im.listMembers(channelId);
  }
}

function summaryOf(manifest: CapabilityManifest): PublishCatalogResult['entries'][number] {
  return {
    id: manifest.id,
    version: manifest.version,
    title: manifest.title,
    requiredScopes: [...manifest.requiredScopes],
  };
}
