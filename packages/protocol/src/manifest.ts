import { z } from 'zod';
import { jsonValueSchema } from './json.js';
import { isSupportedProtocolVersion, MANIFEST_SCHEMA_VERSION } from './version.js';

export const capabilityIdSchema = z
  .string()
  .min(3)
  .max(128)
  .regex(
    /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/,
    'must be a lowercase dotted capability id without empty segments',
  );

export const capabilityVersionSchema = z
  .string()
  .max(48)
  .regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,32})?$/, 'must be a semantic version');

export const scopeSchema = z
  .string()
  .min(3)
  .max(64)
  .regex(/^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/, 'must be a lowercase scope');

export const subjectSchema = z
  .string()
  .min(3)
  .max(160)
  .regex(/^(?:node|user):[A-Za-z0-9:._@-]+$/, 'must be node:<id> or user:<id>');

export const providerKindSchema = z.enum(['local', 'agent', 'tool', 'remote']);

export const providerRefSchema = z.object({
  id: z.string().min(1).max(64),
  kind: providerKindSchema,
});

export const protocolRangeSchema = z.object({
  minProtocol: z.string().min(1).max(64),
  maxProtocol: z.string().min(1).max(64).optional(),
});

export const capabilityManifestSchema = z.object({
  schemaVersion: z.literal(MANIFEST_SCHEMA_VERSION),
  id: capabilityIdSchema,
  version: capabilityVersionSchema,
  title: z.string().min(1).max(120),
  description: z.string().max(2000),
  provider: providerRefSchema,
  requiredScopes: z.array(scopeSchema).max(16),
  input: z.object({
    mediaType: z.literal('application/json'),
    schema: jsonValueSchema.optional(),
  }),
  output: z.object({
    mediaType: z.literal('application/json'),
    schema: jsonValueSchema.optional(),
  }),
  compatibility: protocolRangeSchema.optional(),
  tags: z.array(z.string().min(1).max(32)).max(16),
  publishedAt: z.iso.datetime(),
});

export type CapabilityManifest = z.infer<typeof capabilityManifestSchema>;
export type ProviderKind = z.infer<typeof providerKindSchema>;

export function formatCapabilityRef(id: string, version: string): string {
  return `${id}@${version}`;
}

/** Unknown fields are tolerated; unknown protocol versions are not. */
export function isProtocolCompatible(
  manifest: Pick<CapabilityManifest, 'compatibility'>,
  protocolVersion: string,
): boolean {
  if (!manifest.compatibility) return isSupportedProtocolVersion(protocolVersion);
  const { minProtocol, maxProtocol } = manifest.compatibility;
  if (!isSupportedProtocolVersion(protocolVersion)) return false;
  if (protocolVersion < minProtocol) return false;
  if (maxProtocol !== undefined && protocolVersion > maxProtocol) return false;
  return true;
}
