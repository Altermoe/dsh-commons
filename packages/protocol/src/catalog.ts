import { z } from 'zod';
import { canonicalJson } from './canonical.js';
import { jsonValueSchema, type JsonObject } from './json.js';
import {
  capabilityManifestSchema,
  capabilityIdSchema,
  capabilityVersionSchema,
  providerKindSchema,
  scopeSchema,
  type CapabilityManifest,
} from './manifest.js';
import { ed25519PublicJwkSchema, nodeIdSchema, verifyCanonical } from './signing.js';
import { isSupportedProtocolVersion } from './version.js';

export const WELL_KNOWN_PATH = '/.well-known/dsh-commons';

export const nodeDescriptorSchema = z.object({
  protocolVersion: z.string().min(1),
  nodeId: nodeIdSchema,
  name: z.string().min(1).max(120),
  publicKey: ed25519PublicJwkSchema,
  supportedProtocolVersions: z.array(z.string().min(1)).min(1),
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
  entries: z.array(signedCatalogEntrySchema),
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
