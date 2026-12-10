import { z } from 'zod';
import { canonicalJson } from './canonical.js';
import { DshError } from './errors.js';
import { jsonValueSchema, type JsonObject } from './json.js';
import {
  capabilityManifestSchema,
  capabilityIdSchema,
  capabilityVersionSchema,
  providerKindSchema,
  scopeSchema,
  type CapabilityManifest,
} from './manifest.js';
import { isNodeServerVersion } from './node-features.js';
import { ed25519PublicJwkSchema, nodeIdSchema, verifyCanonical } from './signing.js';
import { isSupportedProtocolVersion } from './version.js';

export const WELL_KNOWN_PATH = '/.well-known/dsh-commons';
export const CATALOG_PAGE_SIZE = 100;
export const CATALOG_MAX_ENTRIES = 1_000;
export const catalogCursorSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,400}$/);

const nodeServerMetadataSchema = z.object({
  version: z.string().refine(isNodeServerVersion),
  features: z.array(capabilityIdSchema).max(128),
});

export const nodeDescriptorSchema = z.object({
  protocolVersion: z.string().min(1),
  nodeId: nodeIdSchema,
  name: z.string().min(1).max(120),
  publicKey: ed25519PublicJwkSchema,
  supportedProtocolVersions: z.array(z.string().min(1)).min(1),
  server: nodeServerMetadataSchema.optional().catch(undefined),
  endpoints: z.object({
    invocations: z.string().min(1),
    catalog: z.string().min(1),
    wellKnown: z.string().min(1),
    community: z.url().optional(),
  }),
  generatedAt: z.iso.datetime(),
});

export type NodeDescriptor = z.infer<typeof nodeDescriptorSchema>;

/**
 * A catalog entry is a capability manifest plus the publishing node's
 * signature over the RFC 8785 canonical form of that exact manifest object.
 */
export const signedCatalogEntrySchema = z.object({
  manifest: z.record(z.string(), jsonValueSchema),
  signer: nodeIdSchema,
  signature: z.string().min(16).max(8192),
});

export const catalogResponseSchema = z.object({
  protocolVersion: z.string().min(1),
  nodeId: nodeIdSchema,
  generatedAt: z.iso.datetime(),
  entries: z.array(signedCatalogEntrySchema).max(CATALOG_MAX_ENTRIES),
  next: catalogCursorSchema.optional(),
});

export type CatalogResponse = z.infer<typeof catalogResponseSchema>;
export type SignedCatalogEntry = z.infer<typeof signedCatalogEntrySchema>;

export type CatalogDropReason =
  | 'signer_mismatch'
  | 'signature_invalid'
  | 'manifest_invalid'
  | 'protocol_incompatible';

export interface VerifiedCatalogEntry {
  manifest: CapabilityManifest;
  raw: JsonObject;
  signer: string;
  signature: string;
}

export interface DroppedCatalogEntry {
  id?: string;
  version?: string;
  signer: string;
  reason: CatalogDropReason;
}

export interface CatalogVerification {
  entries: VerifiedCatalogEntry[];
  dropped: DroppedCatalogEntry[];
}

/**
 * Verifies every entry twice: the signature proves the manifest bytes came
 * from the expected node key, and the schema proves the content is a manifest
 * this implementation understands. Anything else is dropped, never rendered.
 */
export async function verifyCatalogResponse(input: {
  response: unknown;
  expectedNodeId: string;
  publicKeyJwk: z.infer<typeof ed25519PublicJwkSchema>;
  protocolVersion: string;
}): Promise<CatalogVerification> {
  const parsed = catalogResponseSchema.parse(input.response);
  const entries: VerifiedCatalogEntry[] = [];
  const dropped: DroppedCatalogEntry[] = [];

  for (const entry of parsed.entries) {
    const raw = entry.manifest;
    const hint = {
      ...(typeof raw['id'] === 'string' ? { id: raw['id'] } : {}),
      ...(typeof raw['version'] === 'string' ? { version: raw['version'] } : {}),
      signer: entry.signer,
    };

    if (parsed.nodeId !== input.expectedNodeId || entry.signer !== input.expectedNodeId) {
      dropped.push({ ...hint, reason: 'signer_mismatch' });
      continue;
    }

    const verified = await verifyCanonical(raw, entry.signature, input.publicKeyJwk);
    if (!verified.ok) {
      dropped.push({ ...hint, reason: 'signature_invalid' });
      continue;
    }

    const manifest = capabilityManifestSchema.safeParse(raw);
    if (!manifest.success) {
      dropped.push({ ...hint, reason: 'manifest_invalid' });
      continue;
    }

    if (!isSupportedProtocolVersion(input.protocolVersion)) {
      dropped.push({ ...hint, reason: 'protocol_incompatible' });
      continue;
    }

    entries.push({
      manifest: manifest.data,
      raw,
      signer: entry.signer,
      signature: entry.signature,
    });
  }

  return { entries, dropped };
}

/** Verify and combine catalog pages, including one bounded response from an older peer. */
export async function readVerifiedCatalog(
  load: (cursor?: string) => Promise<unknown>,
  identity: { expectedNodeId: string; publicKeyJwk: z.infer<typeof ed25519PublicJwkSchema> },
): Promise<CatalogVerification> {
  const entries = new Map<string, VerifiedCatalogEntry>();
  const dropped: DroppedCatalogEntry[] = [];
  const cursors = new Set<string>();
  let count = 0;
  let cursor: string | undefined;
  do {
    const parsed = catalogResponseSchema.safeParse(await load(cursor));
    if (!parsed.success) throw new DshError('CATALOG_SIGNATURE_INVALID', 'Invalid peer catalog');
    const page = parsed.data;
    count += page.entries.length;
    if (count > CATALOG_MAX_ENTRIES || cursors.size >= 20) {
      throw new DshError('CATALOG_SIGNATURE_INVALID', 'Peer catalog exceeds the collection limit');
    }
    const result = await verifyCatalogResponse({
      ...identity,
      response: page,
      protocolVersion: page.protocolVersion,
    });
    for (const item of result.entries) {
      const key = describeCapability(item.manifest.id, item.manifest.version);
      if (!entries.has(key)) entries.set(key, item);
    }
    dropped.push(...result.dropped);
    cursor = page.next;
    if (cursor) {
      if (cursors.has(cursor) || page.nodeId !== identity.expectedNodeId) {
        throw new DshError('CATALOG_SIGNATURE_INVALID', 'Invalid peer catalog continuation');
      }
      cursors.add(cursor);
    }
  } while (cursor);
  return { entries: [...entries.values()], dropped };
}

/** Canonical payload that a node signs when publishing a catalog entry. */
export function catalogEntrySigningPayload(manifest: JsonObject): string {
  return canonicalJson(manifest);
}

export function describeCapability(id: string, version: string): string {
  return `${id}@${version}`;
}

export const capabilitySummarySchema = z.object({
  id: capabilityIdSchema,
  version: capabilityVersionSchema,
  title: z.string().min(1),
  providerKind: providerKindSchema,
  requiredScopes: z.array(scopeSchema),
  status: z.enum(['published', 'retired']),
});

export type CapabilitySummary = z.infer<typeof capabilitySummarySchema>;
