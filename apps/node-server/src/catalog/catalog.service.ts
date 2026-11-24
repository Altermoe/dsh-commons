import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  capabilityIdSchema,
  capabilityVersionSchema,
  CATALOG_PAGE_SIZE,
  DshError,
  formatCapabilityRef,
  PROTOCOL_VERSION,
  sha256Hex,
  signCanonical,
  type CapabilityManifest,
  type CatalogResponse,
  type SignedCatalogEntry,
} from '@dsh-commons/protocol';
import { Injectable } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { DbService } from '../db/db.service.js';
import { capabilities, capabilityReleases, providers, type CapabilityRow } from '../db/schema.js';
import { IdentityService } from '../identity/identity.service.js';

@Injectable()
export class CatalogService {
  constructor(
    private readonly db: DbService,
    private readonly identity: IdentityService,
  ) {}

  async publish(manifest: CapabilityManifest): Promise<CapabilityRow> {
    const db = this.db.db;
    const manifestHash = sha256Hex(canonicalJson(manifest));
    const publishedAt = new Date(manifest.publishedAt);

    await db
      .insert(providers)
      .values({ id: manifest.provider.id, kind: manifest.provider.kind })
      .onConflictDoUpdate({
        target: providers.id,
        set: { kind: manifest.provider.kind },
      });

    const existing = await db
      .select()
      .from(capabilities)
      .where(and(eq(capabilities.id, manifest.id), eq(capabilities.version, manifest.version)))
      .limit(1);

    const current = existing[0];
    if (current) {
      if (current.manifestHash === manifestHash && current.status === 'published') {
        return current;
      }
      throw new DshError(
        'IDEMPOTENCY_CONFLICT',
        `capability ${formatCapabilityRef(manifest.id, manifest.version)} is already published with different content`,
      );
    }

    await db.transaction(async (tx) => {
      await tx.insert(capabilities).values({
        id: manifest.id,
        version: manifest.version,
        providerId: manifest.provider.id,
        status: 'published',
        manifest,
        manifestHash,
        publishedAt,
      });
      await tx.insert(capabilityReleases).values({
        releaseId: randomUUID(),
        capabilityId: manifest.id,
        version: manifest.version,
        manifestHash,
        manifest,
      });
    });

    const created = await db
      .select()
      .from(capabilities)
      .where(and(eq(capabilities.id, manifest.id), eq(capabilities.version, manifest.version)))
      .limit(1);
    if (!created[0]) {
      throw new DshError('INTERNAL_ERROR', 'capability publish did not persist');
    }
    return created[0];
  }

  async listPublished(): Promise<CapabilityRow[]> {
    return this.db.db
      .select()
      .from(capabilities)
      .where(eq(capabilities.status, 'published'))
      .orderBy(asc(capabilities.id), asc(capabilities.version));
  }

  async listAll(): Promise<CapabilityRow[]> {
    return this.db.db
      .select()
      .from(capabilities)
      .orderBy(asc(capabilities.id), asc(capabilities.version));
  }

  async find(id: string, version: string): Promise<CapabilityRow | null> {
    const rows = await this.db.db
      .select()
      .from(capabilities)
      .where(and(eq(capabilities.id, id), eq(capabilities.version, version)))
      .limit(1);
    return rows[0] ?? null;
  }

  /**
   * Resolves a capability for invocation. The three failure modes are kept
   * distinct: never published (404), wrong version (409), retired (410-ish 404).
   */
  async resolve(id: string, version: string): Promise<CapabilityRow> {
    const rows = await this.db.db
      .select()
      .from(capabilities)
      .where(eq(capabilities.id, id))
      .orderBy(asc(capabilities.version));
    if (rows.length === 0) {
      throw new DshError('CAPABILITY_NOT_FOUND', `capability ${id} is not published on this node`);
    }
    const match = rows.find((row) => row.version === version);
    if (!match) {
      throw new DshError(
        'CAPABILITY_VERSION_MISMATCH',
        `capability ${id} has no version ${version}`,
        { availableVersions: rows.map((row) => row.version) },
      );
    }
    if (match.status !== 'published') {
      throw new DshError(
        'CAPABILITY_RETIRED',
        `capability ${formatCapabilityRef(id, version)} is retired`,
      );
    }
    return match;
  }

  async retire(id: string, version: string): Promise<CapabilityRow> {
    const row = await this.find(id, version);
    if (!row) {
      throw new DshError(
        'CAPABILITY_NOT_FOUND',
        `capability ${formatCapabilityRef(id, version)} is not published`,
      );
    }
    if (row.status === 'retired') return row;
    await this.db.db
      .update(capabilities)
      .set({ status: 'retired', retiredAt: new Date() })
      .where(and(eq(capabilities.id, id), eq(capabilities.version, version)));
    return { ...row, status: 'retired', retiredAt: new Date() };
  }

  /** Catalog response consumed by peers; every entry is signed by this node. */
  async buildCatalogResponse({
    limit = CATALOG_PAGE_SIZE,
    cursor,
  }: { limit?: number; cursor?: string } = {}): Promise<CatalogResponse> {
    let position: [string, string] | undefined;
    if (cursor) {
      try {
        position = z
          .tuple([capabilityIdSchema, capabilityVersionSchema])
          .parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown);
      } catch {
        throw new DshError('BAD_REQUEST', 'Invalid capability catalog cursor');
      }
    }
    const rows = await this.db.db
      .select()
      .from(capabilities)
      .where(
        and(
          eq(capabilities.status, 'published'),
          position
            ? sql`(${capabilities.id}, ${capabilities.version}) > (${position[0]}, ${position[1]})`
            : undefined,
        ),
      )
      .orderBy(asc(capabilities.id), asc(capabilities.version))
      .limit(limit + 1);
    const entries: SignedCatalogEntry[] = [];
    for (const row of rows.slice(0, limit)) {
      entries.push({
        manifest: row.manifest as unknown as Record<string, never>,
        signer: this.identity.nodeId,
        signature: await signCanonical(
          row.manifest,
          this.identity.privateKeyJwk,
          this.identity.nodeId,
        ),
      });
    }
    return {
      protocolVersion: PROTOCOL_VERSION,
      nodeId: this.identity.nodeId,
      generatedAt: new Date().toISOString(),
      entries,
      ...(rows.length > limit
        ? {
            next: Buffer.from(
              JSON.stringify([rows[limit - 1]!.id, rows[limit - 1]!.version]),
            ).toString('base64url'),
          }
        : {}),
    };
  }
}
