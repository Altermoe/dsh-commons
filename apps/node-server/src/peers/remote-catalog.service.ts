import {
  DshError,
  readVerifiedCatalog,
  type CapabilityManifest,
  type DroppedCatalogEntry,
  type Ed25519PublicJwk,
} from '@dsh-commons/protocol';
import { OutboundHttp, outboundUrl } from '@dsh-commons/sdk/outbound';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AppConfig } from '../config/env.js';
import { APP_CONFIG } from '../common/tokens.js';
import type { PeerRow } from '../db/schema.js';
import { PeersService } from '../peers/peers.service.js';

export interface RemoteCatalogResult {
  peer: { nodeId: string; name: string; endpoint: string; trustLevel: string };
  generatedAt: string;
  entries: { manifest: CapabilityManifest }[];
  dropped: DroppedCatalogEntry[];
}

/** Pulls a peer's catalog and keeps only entries whose source is proven. */
@Injectable()
export class RemoteCatalogService {
  private readonly logger = new Logger(RemoteCatalogService.name);
  private readonly outbound: OutboundHttp;

  constructor(
    private readonly peers: PeersService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.outbound = new OutboundHttp({
      allowPrivate: config.peerPrivateOrigins,
      allowOrigins: config.peerOrigins ?? (config.env === 'production' ? [] : undefined),
      developmentLoopback: config.env !== 'production' && config.peerOrigins === undefined,
      deniedCode: 'PEER_OUTBOUND_DENIED',
      failureCode: 'PEER_UNREACHABLE',
      timeoutMs: config.providerTimeoutMs,
    });
  }

  async fetchPeerCatalog(nodeId: string): Promise<RemoteCatalogResult> {
    const peer = await this.peers.findActive(nodeId);
    if (!peer) {
      throw new DshError('UNKNOWN_ISSUER', `peer ${nodeId} is not trusted by this node`);
    }

    const url = `${peer.endpoint}/v1/catalog/capabilities`;
    const verification = await readVerifiedCatalog(
      (cursor) => this.getJson(cursor ? `${url}?cursor=${cursor}` : url),
      {
        expectedNodeId: peer.nodeId,
        publicKeyJwk: peer.publicKey as unknown as Ed25519PublicJwk,
      },
    );

    if (verification.dropped.length > 0) {
      this.logger.warn(
        `dropped ${verification.dropped.length} catalog entries from ${peer.nodeId}: ${verification.dropped
          .map((entry) => entry.reason)
          .join(', ')}`,
      );
    }

    return {
      peer: {
        nodeId: peer.nodeId,
        name: peer.name,
        endpoint: peer.endpoint,
        trustLevel: peer.trustLevel,
      },
      generatedAt: new Date().toISOString(),
      entries: verification.entries.map((entry) => ({ manifest: entry.manifest })),
      dropped: verification.dropped,
    };
  }

  async descriptorOf(peer: PeerRow): Promise<unknown> {
    return this.getJson(`${peer.endpoint}/.well-known/dsh-commons`);
  }

  private async getJson(url: string): Promise<unknown> {
    let address: URL;
    try {
      address = outboundUrl(url);
    } catch {
      throw new DshError('PEER_OUTBOUND_DENIED', 'Invalid peer endpoint');
    }
    const response = await this.outbound.request(address, { limit: 8 * 1024 * 1024 });
    if (response.status !== 200) {
      throw new DshError('PEER_UNREACHABLE', `peer responded with ${response.status}`, {
        status: response.status,
      });
    }
    try {
      return JSON.parse(response.body.toString('utf8')) as unknown;
    } catch {
      throw new DshError('PEER_UNREACHABLE', 'peer returned invalid JSON');
    }
  }
}
