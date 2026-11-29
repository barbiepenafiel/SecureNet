-- ─────────────────────────────────────────────────────────────
-- Faster queries
-- Run once in the Supabase SQL Editor (safe to run more than once).
-- Adds indexes only. No data is changed. Writing to `alerts` may wait a few
-- seconds while they are built.
-- ─────────────────────────────────────────────────────────────

-- The agent looks for a device's alerts by the text in `meta` ("IP: 1.2.3.4 "),
-- which read the whole table (34,000+ rows) several times per status change.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE INDEX IF NOT EXISTS alerts_meta_trgm_idx ON alerts USING gin (meta extensions.gin_trgm_ops);

-- Open alerts: the agent closing them, the sidebar badge, Recent Alerts.
-- Only the open ones are in this index, so it stays small.
CREATE INDEX IF NOT EXISTS alerts_open_idx ON alerts (severity, created_at DESC) WHERE resolved_at IS NULL;

ANALYZE alerts;
