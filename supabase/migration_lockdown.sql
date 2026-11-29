-- ─────────────────────────────────────────────────────────────
-- Lock down the remaining tables
-- Run once in the Supabase SQL Editor, AFTER migration_accounts.sql
-- (safe to run more than once).
--
-- These tables had row-level security off, so anyone with the site's public
-- key could read and change them without signing in. Now:
--   • not signed in                → nothing
--   • signed in, account not ready → nothing
--   • IT Staff / Network Admin     → read (config backups: Network Admin only)
--   • changes from the browser     → Network Admin only, and only where the
--                                    dashboard has a form for it
-- The agent and the server use the service role and are not affected.
-- No rows are changed or deleted.
-- ─────────────────────────────────────────────────────────────

BEGIN;

DO $$
DECLARE
  t text;
  p record;
BEGIN
  IF to_regprocedure('public.has_app_access()') IS NULL THEN
    RAISE EXCEPTION 'Run supabase/migration_accounts.sql first';
  END IF;

  FOREACH t IN ARRAY ARRAY['config_backups', 'status_events', 'report_snapshots', 'scan_results', 'traffic_samples',
    'lifecycle', 'maintenance_windows', 'clients', 'sla_data']
  LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;

    -- Older policies could still let everyone in: start clean
    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      EXECUTE format('DROP POLICY %I ON %I', p.policyname, t);
    END LOOP;

    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON %I TO authenticated', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO authenticated USING ((SELECT %s()))',
      t || '_read', t, CASE WHEN t = 'config_backups' THEN 'is_net_admin' ELSE 'has_app_access' END);
  END LOOP;

  -- Settings → Maintenance
  IF to_regclass('public.maintenance_windows') IS NOT NULL THEN
    GRANT INSERT, UPDATE, DELETE ON maintenance_windows TO authenticated;
    CREATE POLICY maintenance_windows_write ON maintenance_windows FOR ALL TO authenticated
      USING ((SELECT is_net_admin())) WITH CHECK ((SELECT is_net_admin()));
  END IF;

  -- Settings → Manage: renaming a device renames its lifecycle row
  IF to_regclass('public.lifecycle') IS NOT NULL THEN
    GRANT UPDATE (device_name) ON lifecycle TO authenticated;
    CREATE POLICY lifecycle_write ON lifecycle FOR UPDATE TO authenticated
      USING ((SELECT is_net_admin())) WITH CHECK ((SELECT is_net_admin()));
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Check: this lists any table in `public` that still has row-level security
-- off. Expected: no rows.
SELECT c.relname AS table_without_rls
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
ORDER BY 1;
