import { readFile, chmod, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import {
  ed25519PrivateJwkSchema,
  generateNodeKeyPair,
  nodeIdFromPublicKey,
  publicKeyOf,
  type Ed25519PrivateJwk,
  type Ed25519PublicJwk,
  type NodeDescriptor,
  type NodeKeyPair,
  type NodeServerFeature,
} from '@dsh-commons/protocol';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { AppConfig } from '../config/env.js';
import { APP_CONFIG } from '../common/tokens.js';

const { version: serverVersion } = createRequire(import.meta.url)('../../package.json') as {
  version: string;
};
const serverFeatures = ['node.root-admin', 'node.settings'] satisfies NodeServerFeature[];

interface StoredKeyFile {
  nodeId?: string;
  privateKeyJwk: Ed25519PrivateJwk;
  publicKeyJwk?: Ed25519PublicJwk;
}

/**
 * Owns the node key pair. The private key never leaves this service; the public
 * key and derived nodeId are published through `/.well-known/dsh-commons`.
 */
@Injectable()
export class IdentityService implements OnModuleInit {
  private readonly logger = new Logger(IdentityService.name);
  private keyPair!: NodeKeyPair;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async onModuleInit(): Promise<void> {
    this.keyPair = await this.loadOrCreate();
    this.logger.log(`node identity ${this.keyPair.nodeId}`);
  }

  get nodeId(): string {
    return this.keyPair.nodeId;
  }

  get publicKeyJwk(): Ed25519PublicJwk {
    return this.keyPair.publicKeyJwk;
  }

  get privateKeyJwk(): Ed25519PrivateJwk {
    return this.keyPair.privateKeyJwk;
  }

  descriptor(baseUrl: string, name = this.config.nodeName): NodeDescriptor {
    const root = baseUrl.replace(/\/$/, '');
    const features: NodeServerFeature[] = [...serverFeatures];
    if (this.config.community)
      features.push('community.operator-grants', 'community.root-operator');
    return {
      protocolVersion: 'dsh.envelope/1',
      nodeId: this.nodeId,
      name,
      publicKey: this.publicKeyJwk,
      supportedProtocolVersions: ['dsh.envelope/1'],
      server: { version: serverVersion, features },
      endpoints: {
        invocations: `${root}/v1/invocations`,
        catalog: `${root}/v1/catalog/capabilities`,
        wellKnown: `${root}/.well-known/dsh-commons`,
        ...(this.config.community ? { community: `${root}/v1/community/directory` } : {}),
      },
      generatedAt: new Date().toISOString(),
    };
  }

  private async loadOrCreate(): Promise<NodeKeyPair> {
    if (this.config.inlinePrivateKeyJwk) {
      return this.fromInline(this.config.inlinePrivateKeyJwk);
    }

    const file = resolve(this.config.keyFile);
    const existing = await this.readKeyFile(file);
    if (existing) return existing;

    const generated = await generateNodeKeyPair();
    await mkdir(dirname(file), { recursive: true });
    const payload: StoredKeyFile = {
      nodeId: generated.nodeId,
      privateKeyJwk: generated.privateKeyJwk,
      publicKeyJwk: generated.publicKeyJwk,
    };
    try {
      await writeFile(file, `${JSON.stringify(payload, null, 2)}\n`, {
        encoding: 'utf8',
        mode: 0o600,
        flag: 'wx',
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        const raced = await this.readKeyFile(file);
        if (raced) return raced;
      }
      throw error;
    }
    await this.enforcePermissions(file);
    this.logger.log(`generated a new node key at ${file}`);
    return generated;
  }

  private async readKeyFile(file: string): Promise<NodeKeyPair | null> {
    let raw: string;
    try {
      raw = await readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    return this.fromStored(JSON.parse(raw) as StoredKeyFile, file);
  }

  private fromInline(value: string): NodeKeyPair {
    const parsed = JSON.parse(value) as unknown;
    const privateKeyJwk = ed25519PrivateJwkSchema.parse(
      typeof parsed === 'object' && parsed !== null && 'privateKeyJwk' in parsed
        ? (parsed as StoredKeyFile).privateKeyJwk
        : parsed,
    );
    const publicKeyJwk = publicKeyOf(privateKeyJwk);
    return { nodeId: nodeIdFromPublicKey(publicKeyJwk), privateKeyJwk, publicKeyJwk };
  }

  private fromStored(stored: StoredKeyFile, file: string): NodeKeyPair {
    const privateKeyJwk = ed25519PrivateJwkSchema.parse(stored.privateKeyJwk);
    const publicKeyJwk = publicKeyOf(privateKeyJwk);
    const nodeId = nodeIdFromPublicKey(publicKeyJwk);
    if (stored.nodeId !== undefined && stored.nodeId !== nodeId) {
      throw new Error(`node key file ${file} is inconsistent: stored nodeId does not match key`);
    }
    return { nodeId, privateKeyJwk, publicKeyJwk };
  }

  private async enforcePermissions(file: string): Promise<void> {
    if (process.platform === 'win32') {
      this.logger.warn(
        'node key permissions are not POSIX-enforced on Windows; restrict the key file with NTFS ACLs',
      );
      return;
    }
    await chmod(file, 0o600);
  }
}
