import {
  DshError,
  PROTOCOL_VERSION,
  verifyCatalogResponse,
  type CapabilityManifest,
  type DroppedCatalogEntry,
  type Ed25519PublicJwk,
} from '@dsh-commons/protocol';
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

  constructor(
    private readonly peers: PeersService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async fetchPeerCatalog(nodeId: string): Promise<RemoteCatalogResult> {
    const peer = await this.peers.findActive(nodeId);
    if (!peer) {
      throw new DshError('UNKNOWN_ISSUER', `peer ${nodeId} is not trusted by this node`);
    }

    const response = await this.getJson(`${peer.endpoint}/v1/catalog/capabilities`);
    const verification = await verifyCatalogResponse({
      response,
      expectedNodeId: peer.nodeId,
      publicKeyJwk: peer.publicKey as unknown as Ed25519PublicJwk,
      protocolVersion: readProtocolVersion(response),
    });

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
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(this.config.providerTimeoutMs),
      });
    } catch (error) {
      throw new DshError('PEER_UNREACHABLE', `could not reach ${url}`, {
        cause: error instanceof Error ? error.name : 'unknown',
      });
    }
    if (!response.ok) {
      throw new DshError('PEER_UNREACHABLE', `peer responded with ${response.status}`, {
        status: response.status,
      });
    }
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new DshError('PEER_UNREACHABLE', 'peer returned invalid JSON');
    }
  }
}

function readProtocolVersion(value: unknown): string {
  if (typeof value === 'object' && value !== null && 'protocolVersion' in value) {
    const version = (value as { protocolVersion?: unknown }).protocolVersion;
    if (typeof version === 'string') return version;
  }
  return PROTOCOL_VERSION;
}
