import type { CapabilityManifest, NodeSettings } from '@dsh-commons/protocol';
import {
  bigint,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const providers = pgTable('providers', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const capabilities = pgTable(
  'capabilities',
  {
    id: text('id').notNull(),
    version: text('version').notNull(),
    providerId: text('provider_id')
      .notNull()
      .references(() => providers.id),
    status: text('status').notNull().default('published'),
    manifest: jsonb('manifest').$type<CapabilityManifest>().notNull(),
    manifestHash: text('manifest_hash').notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
    retiredAt: timestamp('retired_at', { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.id, table.version] }),
    index('capabilities_provider_idx').on(table.providerId),
    index('capabilities_status_idx').on(table.status),
  ],
);

export const capabilityReleases = pgTable(
  'capability_releases',
  {
    releaseId: uuid('release_id').primaryKey(),
    capabilityId: text('capability_id').notNull(),
    version: text('version').notNull(),
    manifestHash: text('manifest_hash').notNull(),
    manifest: jsonb('manifest').$type<CapabilityManifest>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('capability_releases_unique').on(
      table.capabilityId,
      table.version,
      table.manifestHash,
    ),
  ],
);

export const peers = pgTable('peers', {
  nodeId: text('node_id').primaryKey(),
  name: text('name').notNull(),
  endpoint: text('endpoint').notNull(),
  publicKey: jsonb('public_key').$type<Record<string, unknown>>().notNull(),
  trustLevel: text('trust_level').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  validUntil: timestamp('valid_until', { withTimezone: true }),
});

export const grants = pgTable(
  'grants',
  {
    grantId: uuid('grant_id').primaryKey(),
    subject: text('subject').notNull(),
    capabilityId: text('capability_id').notNull(),
    scopes: text('scopes').array().notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [index('grants_subject_capability_idx').on(table.subject, table.capabilityId)],
);

export const invocations = pgTable(
  'invocations',
  {
    invocationId: uuid('invocation_id').notNull().defaultRandom(),
    requestId: text('request_id').notNull(),
    issuer: text('issuer'),
    audience: text('audience'),
    capabilityId: text('capability_id'),
    capabilityVersion: text('capability_version'),
    subject: text('subject'),
    scopes: text('scopes').array().notNull().default([]),
    requestHash: text('request_hash').notNull(),
    decision: text('decision').notNull(),
    outcome: text('outcome').notNull(),
    errorCode: text('error_code'),
    httpStatus: integer('http_status').notNull(),
    durationMs: integer('duration_ms').notNull(),
    resultSummary: jsonb('result_summary'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('invocations_issuer_request_idx').on(table.issuer, table.requestId),
    primaryKey({ columns: [table.invocationId, table.createdAt] }),
    index('invocations_created_idx').on(table.createdAt.desc(), table.invocationId.desc()),
    index('invocations_request_idx').on(
      table.requestId,
      table.createdAt.desc(),
      table.invocationId.desc(),
    ),
    index('invocations_subject_idx').on(
      table.subject,
      table.createdAt.desc(),
      table.invocationId.desc(),
    ),
  ],
);

export const seenNonces = pgTable(
  'seen_nonces',
  {
    issuer: text('issuer').notNull(),
    nonce: text('nonce').notNull(),
    requestId: text('request_id').notNull(),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.issuer, table.nonce] }),
    index('seen_nonces_expires_idx').on(table.expiresAt),
  ],
);

export const nodeRootAdmins = pgTable('node_root_admins', {
  nodeId: text('node_id').primaryKey(),
  credentialDigest: text('credential_digest').notNull(),
  claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().defaultNow(),
});

export const nodeSettings = pgTable('node_settings', {
  nodeId: text('node_id').primaryKey(),
  revision: bigint('revision', { mode: 'number' }).notNull(),
  settings: jsonb('settings').$type<NodeSettings>().notNull(),
});

export type ProviderRow = typeof providers.$inferSelect;
export type CapabilityRow = typeof capabilities.$inferSelect;
export type PeerRow = typeof peers.$inferSelect;
export type GrantRow = typeof grants.$inferSelect;
export type InvocationRow = typeof invocations.$inferSelect;
