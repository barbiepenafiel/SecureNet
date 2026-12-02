-- ─────────────────────────────────────────────────────────────
-- Sign-ins and sign-outs in the activity log
-- Run once in the Supabase SQL Editor, AFTER migration_events.sql
-- (safe to run more than once).
--
-- Recorded by the database when Supabase opens or closes a session, so every
-- way of signing in counts (password, invitation or reset link) and nobody can
-- leave it out. Shown in Audit Log → Sign-ins: who, when, from which address
-- and which browser. Nobody is notified.
--
-- A sign-out is recorded when the person selects Sign out, or when "sign out
-- everywhere" ends their sessions (for example after a password reset).
-- Closing the browser tab is not a sign-out: the session stays open.
-- ─────────────────────────────────────────────────────────────

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.record_event(text, text, uuid, text, text, text, text, text, bigint, uuid, text, text, text, jsonb)') IS NULL THEN
    RAISE EXCEPTION 'Run supabase/migration_events.sql first';
  END IF;
END $$;

-- A category of their own, so the many sign-ins don't bury account changes
ALTER TABLE event_types DROP CONSTRAINT IF EXISTS event_types_category_check;
ALTER TABLE event_types ADD CONSTRAINT event_types_category_check
  CHECK (category IN ('network', 'alerts', 'users', 'sessions', 'devices', 'settings', 'other'));

INSERT INTO event_types (key, label, category, severity, notify) VALUES
  ('session.signed_in',  'Signed In',  'sessions', 'info', 'none'),
  ('session.signed_out', 'Signed Out', 'sessions', 'info', 'none')
ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, category = EXCLUDED.category,
  severity = EXCLUDED.severity, notify = EXCLUDED.notify;

-- "Chrome on Windows" from a browser's user agent text
CREATE OR REPLACE FUNCTION browser_summary(ua text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN COALESCE(ua, '') = '' THEN '—' ELSE
    CASE WHEN ua ~* 'Edg/' THEN 'Edge' WHEN ua ~* 'OPR/|Opera' THEN 'Opera' WHEN ua ~* 'SamsungBrowser' THEN 'Samsung Internet'
         WHEN ua ~* 'Firefox/|FxiOS' THEN 'Firefox' WHEN ua ~* 'Chrome/|CriOS' THEN 'Chrome' WHEN ua ~* 'Safari/' THEN 'Safari'
         ELSE 'Browser' END
    || ' on ' ||
    CASE WHEN ua ~* 'Android' THEN 'Android' WHEN ua ~* 'iPhone|iPad|iPod' THEN 'iPhone/iPad' WHEN ua ~* 'Windows' THEN 'Windows'
         WHEN ua ~* 'Mac OS X|Macintosh' THEN 'Mac' WHEN ua ~* 'CrOS' THEN 'Chromebook' WHEN ua ~* 'Linux' THEN 'Linux'
         ELSE 'another system' END
  END;
$$;

-- One trigger for both. Columns are read by name from the row, so it keeps
-- working if Supabase adds or renames optional columns.
CREATE OR REPLACE FUNCTION log_session_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  s   jsonb := to_jsonb(CASE WHEN TG_OP = 'INSERT' THEN NEW ELSE OLD END);
  uid uuid  := (s->>'user_id')::uuid;
  p   profiles%ROWTYPE;
BEGIN
  SELECT * INTO p FROM profiles WHERE id = uid;
  -- No profile: not a SecureNet account, or the account is being removed
  -- (its sessions go with it; "User Removed" is already in the log)
  IF NOT FOUND THEN RETURN NULL; END IF;

  BEGIN
    PERFORM record_event(
      CASE WHEN TG_OP = 'INSERT' THEN 'session.signed_in' ELSE 'session.signed_out' END,
      p.email, uid, COALESCE(NULLIF(p.full_name, ''), p.email),
      p_ip    => NULLIF(host((s->>'ip')::inet), ''),
      p_after => browser_summary(s->>'user_agent'),
      p_key   => lower(TG_OP) || ':' || (s->>'id'));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'SecureNet sign-in log: %', SQLERRM;   -- never blocks signing in or out
  END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS securenet_session_log ON auth.sessions;
CREATE TRIGGER securenet_session_log
  AFTER INSERT OR DELETE ON auth.sessions
  FOR EACH ROW EXECUTE FUNCTION log_session_change();

-- Searching the log for a person's sign-ins
CREATE INDEX IF NOT EXISTS audit_log_actor_time_idx ON audit_log (actor_id, logged_at DESC) WHERE actor_id IS NOT NULL;

COMMIT;

NOTIFY pgrst, 'reload schema';
