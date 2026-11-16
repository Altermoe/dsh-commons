import type { Migration } from '../migrator.js';

const up = `
CREATE TABLE IF NOT EXISTS providers (
  id text PRIMARY KEY,
  kind text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS capabilities (
  id text NOT NULL,
  version text NOT NULL,
  provider_id text NOT NULL REFERENCES providers(id),
  status text NOT NULL DEFAULT 'published',
  manifest jsonb NOT NULL,
  manifest_hash text NOT NULL,
  published_at timestamptz NOT NULL,
  retired_at timestamptz,
  CONSTRAINT capabilities_pkey PRIMARY KEY (id, version),
  CONSTRAINT capabilities_status_check CHECK (status IN ('published', 'retired'))
);

CREATE INDEX IF NOT EXISTS capabilities_provider_idx ON capabilities (provider_id);
CREATE INDEX IF NOT EXISTS capabilities_status_idx ON capabilities (status);

CREATE TABLE IF NOT EXISTS capability_releases (
  release_id uuid PRIMARY KEY,
  capability_id text NOT NULL,
  version text NOT NULL,
  manifest_hash text NOT NULL,
  manifest jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT capability_releases_unique UNIQUE (capability_id, version, manifest_hash)
);

CREATE TABLE IF NOT EXISTS peers (
  node_id text PRIMARY KEY,
  name text NOT NULL,
  endpoint text NOT NULL,
  public_key jsonb NOT NULL,
  trust_level text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT peers_trust_level_check CHECK (trust_level IN ('catalog', 'invoke'))
);

CREATE TABLE IF NOT EXISTS grants (
  grant_id uuid PRIMARY KEY,
  subject text NOT NULL,
  capability_id text NOT NULL,
  scopes text[] NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS grants_subject_capability_idx ON grants (subject, capability_id);

CREATE TABLE IF NOT EXISTS invocations (
  invocation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id text NOT NULL,
  issuer text,
  audience text,
  capability_id text,
  capability_version text,
  subject text,
  scopes text[] NOT NULL DEFAULT '{}',
  request_hash text NOT NULL,
  decision text NOT NULL,
  outcome text NOT NULL,
  error_code text,
  http_status integer NOT NULL,
  duration_ms integer NOT NULL,
  result_summary jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invocations_decision_check CHECK (decision IN ('allowed', 'denied')),
  CONSTRAINT invocations_outcome_check CHECK (outcome IN ('succeeded', 'failed', 'timed_out', 'rejected'))
);

CREATE INDEX IF NOT EXISTS invocations_issuer_request_idx ON invocations (issuer, request_id);
CREATE INDEX IF NOT EXISTS invocations_created_idx ON invocations (created_at DESC);

CREATE TABLE IF NOT EXISTS seen_nonces (
  issuer text NOT NULL,
  nonce text NOT NULL,
  request_id text NOT NULL,
  seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT seen_nonces_pkey PRIMARY KEY (issuer, nonce)
);

CREATE INDEX IF NOT EXISTS seen_nonces_expires_idx ON seen_nonces (expires_at);
`;

const down = `
DROP TABLE IF EXISTS seen_nonces;
DROP TABLE IF EXISTS invocations;
DROP TABLE IF EXISTS grants;
DROP TABLE IF EXISTS peers;
DROP TABLE IF EXISTS capability_releases;
DROP TABLE IF EXISTS capabilities;
DROP TABLE IF EXISTS providers;
`;

export const migration0001: Migration = {
  id: '0001_init',
  up,
  down,
};
