import type { Migration } from '../migrator.js';

export const migration0003: Migration = {
  id: '0003_capability_operations',
  up: `
CREATE TABLE invocation_windows (
  issuer text NOT NULL,
  capability_id text NOT NULL,
  window_start timestamptz NOT NULL,
  used integer NOT NULL CHECK (used > 0),
  PRIMARY KEY (issuer, capability_id, window_start)
);
CREATE INDEX invocation_windows_expiry_idx ON invocation_windows (window_start);

ALTER TABLE invocations RENAME TO invocations_legacy;
CREATE TABLE invocations (LIKE invocations_legacy INCLUDING DEFAULTS INCLUDING CONSTRAINTS)
  PARTITION BY RANGE (created_at);
ALTER TABLE invocations ADD PRIMARY KEY (invocation_id, created_at);
CREATE TABLE invocations_other PARTITION OF invocations DEFAULT;
DO $partition$
DECLARE
  start_at timestamp;
BEGIN
  FOR month_offset IN 0..1 LOOP
    start_at := date_trunc('month', now() AT TIME ZONE 'UTC') + month_offset * interval '1 month';
    EXECUTE format('CREATE TABLE %I PARTITION OF invocations FOR VALUES FROM (%L) TO (%L)',
      'invocations_m' || to_char(start_at, 'YYYYMM'),
      start_at AT TIME ZONE 'UTC', (start_at + interval '1 month') AT TIME ZONE 'UTC');
  END LOOP;
END
$partition$;
INSERT INTO invocations SELECT * FROM invocations_legacy;
DROP TABLE invocations_legacy;
CREATE INDEX invocations_issuer_request_idx ON invocations (issuer, request_id);
CREATE INDEX invocations_created_idx ON invocations (created_at DESC, invocation_id DESC);
CREATE INDEX invocations_request_idx ON invocations (request_id, created_at DESC, invocation_id DESC);
`,
  down: `
DROP TABLE invocation_windows;
ALTER TABLE invocations RENAME TO invocations_partitioned;
CREATE TABLE invocations (LIKE invocations_partitioned INCLUDING DEFAULTS INCLUDING CONSTRAINTS);
INSERT INTO invocations SELECT * FROM invocations_partitioned;
DROP TABLE invocations_partitioned;
ALTER TABLE invocations ADD PRIMARY KEY (invocation_id);
CREATE INDEX invocations_issuer_request_idx ON invocations (issuer, request_id);
CREATE INDEX invocations_created_idx ON invocations (created_at DESC);
`,
};
