import { readFile as readFileFromDisk } from 'node:fs/promises';
import {
  ed25519PrivateJwkSchema,
  ed25519PublicJwkSchema,
  nodeIdFromPublicKey,
  nodeIdSchema,
  publicKeyOf,
  subjectSchema,
  type Ed25519PrivateJwk,
  type Ed25519PublicJwk,
} from '@dsh-commons/protocol';
import { isCommunityOrigin } from '@dsh-commons/protocol/community';
import { z } from 'zod';
import { CommonsPluginError, type LocalErrorCode } from './errors.js';

const ALIAS_PATTERN = /^[a-z][a-z0-9-]{0,15}$/;

const aliasSchema = z
  .string()
  .regex(ALIAS_PATTERN, 'must be 1-16 lowercase letters, digits or dashes, starting with a letter');

const endpointSchema = z.url({ protocol: /^https?$/ });

/** Community browsing can run independently of the capability signing identity. */
export const communityConfigSchema = z
  .strictObject({
    enabled: z.boolean().default(true),
    allowPrivateOrigins: z.array(z.string().refine(isCommunityOrigin)).max(32).default([]),
    recommendedSources: z.array(endpointSchema.max(2048)).max(16).default([]),
  })
  .prefault({});

export type CommunityPluginConfig = z.output<typeof communityConfigSchema>;

/** One peer the plugin may browse and invoke, pinned to its identity. */
export const peerConfigSchema = z
  .object({
    alias: aliasSchema,
    endpoint: endpointSchema,
    nodeId: nodeIdSchema,
    publicKeyJwk: ed25519PublicJwkSchema,
  })
  .strict();

/** Raw plugin configuration as it appears in the Loader row. */
export const dshCommonsConfigSchema = z
  .object({
    identity: z
      .object({
        /** Absolute path of the Ed25519 JWK file shared with the node server. */
        keyFile: z.string().min(1).optional(),
      })
      .strict()
      .prefault({}),
    /** The node this DSH operates or reads: local catalog plus admin endpoints. */
    node: z
      .object({
        alias: aliasSchema.default('local'),
        endpoint: endpointSchema,
      })
      .strict()
      .optional(),
    /** Additional callable targets, pinned by node id and public key. */
    peers: z.array(peerConfigSchema).max(32).default([]),
    community: communityConfigSchema,
    /** Subject used in signed envelopes; defaults to `node:<identity nodeId>`. */
    subject: subjectSchema.optional(),
    admin: z
      .object({
        enabled: z.boolean().default(false),
        auth: z.enum(['token', 'iam']).optional(),
        /** Credential or environment variable name holding the admin token. */
        tokenKey: z
          .string()
          .regex(/^[A-Z][A-Z0-9_]*$/, 'must be an environment-style name')
          .default('DSH_COMMONS_ADMIN_TOKEN'),
      })
      .strict()
      .prefault({}),
    tools: z
      .object({
        /** Capability refs (`<alias>/<id>@<version>`) enabled for every new agent. */
        autoEnable: z.array(z.string().min(3).max(200)).max(32).default([]),
      })
      .strict()
      .prefault({}),
    limits: z
      .object({
        timeoutMs: z.number().int().min(100).max(120_000).default(15_000),
        envelopeTtlSeconds: z.number().int().min(1).max(3600).default(60),
        maxOutputChars: z.number().int().min(256).max(200_000).default(6000),
      })
      .strict()
      .prefault({}),
  })
  .strict()
  .superRefine((value, ctx) => {
    const aliases = new Set<string>();
    const nodeAlias = value.node?.alias;
    if (nodeAlias !== undefined) aliases.add(nodeAlias);
    for (const [index, peer] of value.peers.entries()) {
      if (aliases.has(peer.alias)) {
        ctx.addIssue({
          code: 'custom',
          path: ['peers', index, 'alias'],
          message: `alias "${peer.alias}" is used by another node`,
        });
      }
      aliases.add(peer.alias);
      const derived = nodeIdFromPublicKey(peer.publicKeyJwk);
      if (derived !== peer.nodeId) {
        ctx.addIssue({
          code: 'custom',
          path: ['peers', index, 'nodeId'],
          message: `nodeId does not match the supplied public key (expected ${derived})`,
        });
      }
    }
  });

export type PeerConfig = z.output<typeof peerConfigSchema>;
export type ParsedDshCommonsConfig = z.output<typeof dshCommonsConfigSchema>;

/** Resolved configuration: `identity.keyFile` is always present. */
export interface DshCommonsConfig extends Omit<ParsedDshCommonsConfig, 'identity'> {
  readonly identity: {
    readonly keyFile: string;
    /** Inline private JWK from `DSH_PRIVATE_KEY_JWK`, when configured. */
    readonly inlineKey?: Ed25519PrivateJwk;
  };
}

/** Ed25519 identity used to sign outbound envelopes. */
export interface NodeIdentity {
  readonly nodeId: string;
  readonly privateKeyJwk: Ed25519PrivateJwk;
  readonly publicKeyJwk: Ed25519PublicJwk;
}

/** Secret-free projection of the effective configuration. */
export interface ConfigSummary {
  readonly identity: { readonly nodeId: string; readonly keyFile: string };
  readonly node?: { readonly alias: string; readonly endpoint: string };
  readonly peers: readonly {
    readonly alias: string;
    readonly endpoint: string;
    readonly nodeId: string;
  }[];
  readonly subject: string;
  readonly admin: { readonly enabled: boolean; readonly tokenKey: string };
  readonly tools: { readonly autoEnable: readonly string[] };
  readonly limits: ParsedDshCommonsConfig['limits'];
}

/** Configuration failure carrying every validation issue. */
export class ConfigError extends CommonsPluginError {
  readonly issues: readonly string[];

  constructor(code: LocalErrorCode, message: string, issues: readonly string[] = []) {
    super(code, message, issues.length === 0 ? undefined : { issues: [...issues] });
    this.name = 'ConfigError';
    this.issues = [...issues];
  }
}

/** Dependencies injected for testability. */
export interface ConfigDependencies {
  readonly env?: NodeJS.ProcessEnv;
  readonly readFile?: typeof readFileFromDisk;
}

/** Read the optional community configuration even when no signing key is installed. */
export function parseCommunityPluginConfig(raw: unknown): CommunityPluginConfig {
  const value =
    typeof raw === 'object' && raw !== null && 'community' in raw ? raw.community : undefined;
  const parsed = communityConfigSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new ConfigError(
    'COMMONS_PLUGIN_CONFIG_INVALID',
    'DSH Commons community configuration is invalid',
    parsed.error.issues.map(issueText),
  );
}

function issueText(issue: {
  readonly path: readonly PropertyKey[];
  readonly message: string;
}): string {
  const path = issue.path.length === 0 ? 'config' : issue.path.map(String).join('.');
  return `${path}: ${issue.message}`;
}

/**
 * Resolve the signing configuration for capability tools. The Host treats an
 * absent identity as normal for a community-only profile.
 */
export function parseDshCommonsConfig(
  raw: unknown,
  dependencies: ConfigDependencies = {},
): DshCommonsConfig {
  const env = dependencies.env ?? process.env;
  const parsed = dshCommonsConfigSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new ConfigError(
      'COMMONS_PLUGIN_CONFIG_INVALID',
      'DSH Commons plugin configuration is invalid',
      parsed.error.issues.map(issueText),
    );
  }

  // A profile can correct a stale process environment without restarting DSH.
  if (parsed.data.identity.keyFile !== undefined) {
    return { ...parsed.data, identity: { keyFile: parsed.data.identity.keyFile } };
  }
  const inlineRaw = env['DSH_PRIVATE_KEY_JWK'];
  let inlineKey: Ed25519PrivateJwk | undefined;
  if (inlineRaw !== undefined && inlineRaw.trim().length > 0) {
    try {
      const decoded = JSON.parse(inlineRaw) as unknown;
      const candidate =
        typeof decoded === 'object' && decoded !== null && 'privateKeyJwk' in decoded
          ? (decoded as { privateKeyJwk: unknown }).privateKeyJwk
          : decoded;
      inlineKey = ed25519PrivateJwkSchema.parse(candidate);
    } catch {
      throw new ConfigError(
        'COMMONS_PLUGIN_KEY_UNAVAILABLE',
        'DSH_PRIVATE_KEY_JWK is not a valid Ed25519 private JWK',
      );
    }
  }

  const keyFile = inlineKey ? 'DSH_PRIVATE_KEY_JWK' : env['DSH_KEY_FILE'];
  if (!keyFile?.trim()) {
    throw new ConfigError(
      'COMMONS_PLUGIN_NOT_CONFIGURED',
      'Choose a node key file in Commons settings to enable capability tools.',
    );
  }

  return {
    ...parsed.data,
    identity: {
      keyFile,
      ...(inlineKey === undefined ? {} : { inlineKey }),
    },
  };
}

interface StoredKeyFile {
  nodeId?: string;
  privateKeyJwk: Ed25519PrivateJwk;
  publicKeyJwk?: Ed25519PublicJwk;
}

/**
 * Load the selected identity. Among environment fallbacks the inline JWK wins.
 */
export async function loadIdentity(
  config: DshCommonsConfig,
  dependencies: ConfigDependencies = {},
): Promise<NodeIdentity> {
  if (config.identity.inlineKey !== undefined) {
    return identityFromPrivateKey(config.identity.inlineKey);
  }
  const readFile = dependencies.readFile ?? readFileFromDisk;
  let raw: string;
  try {
    raw = await readFile(config.identity.keyFile, {
      encoding: 'utf8',
      signal: AbortSignal.timeout(5_000),
    });
  } catch (error) {
    throw new ConfigError(
      'COMMONS_PLUGIN_KEY_UNAVAILABLE',
      `cannot read the node key file: ${(error as NodeJS.ErrnoException).code ?? 'read failed'}`,
      [config.identity.keyFile],
    );
  }
  let stored: StoredKeyFile;
  try {
    stored = JSON.parse(raw) as StoredKeyFile;
  } catch {
    throw new ConfigError('COMMONS_PLUGIN_KEY_UNAVAILABLE', 'the node key file is not valid JSON', [
      config.identity.keyFile,
    ]);
  }
  const parsedKey = ed25519PrivateJwkSchema.safeParse(stored?.privateKeyJwk);
  if (!parsedKey.success) {
    throw new ConfigError(
      'COMMONS_PLUGIN_KEY_UNAVAILABLE',
      'the node key file has no valid Ed25519 privateKeyJwk',
      [config.identity.keyFile],
    );
  }
  const identity = identityFromPrivateKey(parsedKey.data);
  if (stored.nodeId !== undefined && stored.nodeId !== identity.nodeId) {
    throw new ConfigError(
      'COMMONS_PLUGIN_KEY_UNAVAILABLE',
      'the node key file is inconsistent: stored nodeId does not match the key',
      [config.identity.keyFile],
    );
  }
  return identity;
}

function identityFromPrivateKey(privateKeyJwk: Ed25519PrivateJwk): NodeIdentity {
  try {
    const publicKeyJwk = publicKeyOf(privateKeyJwk);
    if (publicKeyJwk.x === privateKeyJwk.x)
      return { nodeId: nodeIdFromPublicKey(publicKeyJwk), privateKeyJwk, publicKeyJwk };
  } catch {
    // Crypto provider errors may include input details. Report only the key type.
  }
  throw new ConfigError(
    'COMMONS_PLUGIN_KEY_UNAVAILABLE',
    'The signing key is not a valid Ed25519 key pair.',
  );
}

/** Build a secret-free summary for the panel and diagnostics. */
export function redactedConfigSummary(
  config: DshCommonsConfig,
  identity: NodeIdentity,
): ConfigSummary {
  return {
    identity: { nodeId: identity.nodeId, keyFile: config.identity.keyFile },
    ...(config.node === undefined
      ? {}
      : { node: { alias: config.node.alias, endpoint: config.node.endpoint } }),
    peers: config.peers.map((peer) => ({
      alias: peer.alias,
      endpoint: peer.endpoint,
      nodeId: peer.nodeId,
    })),
    subject: config.subject ?? `node:${identity.nodeId}`,
    admin: { enabled: config.admin.enabled, tokenKey: config.admin.tokenKey },
    tools: { autoEnable: [...config.tools.autoEnable] },
    limits: { ...config.limits },
  };
}
