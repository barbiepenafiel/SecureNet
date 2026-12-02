-- ─────────────────────────────────────────────────────────────
-- Accounts, user notifications and activity log
-- Run once in the Supabase SQL Editor (safe to run more than once).
-- Needs: roles.sql, migration_notifications.sql, migration_objectives.sql.
-- If you ever run this again, run migration_events.sql again after it.
--
--   1. Only a Network Admin can create accounts. The database refuses any
--      new account that was not invited in Settings → Roles & Access, even
--      when Supabase's sign-up API is called directly.
--      FIXES: anyone could sign up and choose their own role
--      (the old trigger copied it from the sign-up request).
--      An invited account can use SecureNet only once its email is verified
--      and its password is set. The database enforces this too.
--   2. `notifications`: messages for one user (account and security events).
--      Network alerts stay in `alerts`; the bell shows both.
--   3. Activity log: who did it, the alert it was about, the notification it
--      caused. Alert actions (acknowledge, resolve …) are recorded.
--   4. Row-level security on alerts and audit_log (both were readable and
--      writable without signing in).
--
-- Existing accounts stay active (one whose email was never verified must
-- set a new password). No existing rows are deleted. Check the list in
-- Settings → Roles & Access afterwards and remove anyone you don't know.
-- ─────────────────────────────────────────────────────────────

BEGIN;

-- ── 1. Account state ─────────────────────────────────────────
DO $$
DECLARE first_run boolean;
BEGIN
  first_run := NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'must_set_password');

  ALTER TABLE profiles ADD COLUMN IF NOT EXISTS email_verified_at   timestamptz;  -- copied from Supabase Auth
  ALTER TABLE profiles ADD COLUMN IF NOT EXISTS must_set_password   boolean NOT NULL DEFAULT false;
  ALTER TABLE profiles ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;

  UPDATE profiles p SET email_verified_at = u.email_confirmed_at
  FROM auth.users u WHERE u.id = p.id AND p.email_verified_at IS DISTINCT FROM u.email_confirmed_at;

  IF first_run THEN
    UPDATE profiles SET must_set_password = true WHERE email_verified_at IS NULL;
  END IF;
END $$;

-- Who an admin is inviting right now. /api/users (server only) writes the row
-- just before the invitation; creating the account uses it up.
CREATE TABLE IF NOT EXISTS account_invites (
  email           text PRIMARY KEY CHECK (email = lower(email)),
  full_name       text NOT NULL,
  role            text NOT NULL CHECK (role IN ('net_admin', 'it_staff')),
  building_access text NOT NULL DEFAULT 'All sites',
  created_at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE account_invites ENABLE ROW LEVEL SECURITY;      -- no policies: no browser access
REVOKE ALL ON account_invites FROM anon, authenticated;
GRANT ALL ON account_invites TO service_role;

-- The one rule for "can use SecureNet"
CREATE OR REPLACE FUNCTION has_app_access()
RETURNS boolean
LANGUAGE sql STABLE
SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid() AND role IN ('net_admin', 'it_staff')
      AND email_verified_at IS NOT NULL AND NOT must_set_password);
$$;

-- Already used by the existing policies: now also require an active account
CREATE OR REPLACE FUNCTION is_net_admin()
RETURNS boolean
LANGUAGE sql STABLE
SECURITY DEFINER SET search_path = public
AS $$
  SELECT has_app_access() AND EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'net_admin');
$$;

CREATE OR REPLACE FUNCTION has_notification_access()
RETURNS boolean
LANGUAGE sql STABLE
SECURITY DEFINER SET search_path = public
AS $$ SELECT has_app_access(); $$;

-- The other tables' policies say "any signed-in user". Add the account check
-- on top (a RESTRICTIVE policy must pass as well as the existing ones).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['devices', 'agent_status', 'buildings', 'floor_designs', 'floor_plans', 'floor_rooms',
    'latency_samples', 'mikrotik_routers', 'mikrotik_interfaces', 'alert_config', 'notification_recipients']
  LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS account_active ON %I', t);
    EXECUTE format('CREATE POLICY account_active ON %I AS RESTRICTIVE FOR ALL TO authenticated
                    USING ((SELECT has_app_access())) WITH CHECK ((SELECT has_app_access()))', t);
  END LOOP;
END $$;

-- ── 2. Activity log columns, user notifications ──────────────
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_id uuid   REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS alert_id bigint REFERENCES alerts(id)     ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS audit_log_alert_idx ON audit_log (alert_id) WHERE alert_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS audit_log_actor_idx ON audit_log (actor_id) WHERE actor_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS notifications (
  id         bigserial   PRIMARY KEY,
  user_id    uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,   -- the only person who sees it
  severity   text        NOT NULL DEFAULT 'info' CHECK (severity IN ('crit', 'warn', 'info')),
  title      text        NOT NULL,
  body       text,
  link       text,                                                              -- page in the dashboard
  audit_id   uuid        REFERENCES audit_log(id) ON DELETE SET NULL,           -- the activity that caused it
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at    timestamptz,
  cleared_at timestamptz,
  UNIQUE (user_id, audit_id)                                                    -- never two for the same activity
);
CREATE INDEX IF NOT EXISTS notifications_user_idx  ON notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_audit_idx ON notifications (audit_id) WHERE audit_id IS NOT NULL;

-- A user reads their own rows and may only change read / cleared.
-- Rows are created by the server and by the triggers below.
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON notifications FROM anon, authenticated;
GRANT SELECT ON notifications TO authenticated;
GRANT UPDATE (read_at, cleared_at) ON notifications TO authenticated;
GRANT ALL ON notifications TO service_role;
GRANT USAGE, SELECT ON SEQUENCE notifications_id_seq TO service_role;
DROP POLICY IF EXISTS notifications_read ON notifications;
DROP POLICY IF EXISTS notifications_mark ON notifications;
CREATE POLICY notifications_read ON notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND (SELECT has_app_access()));
CREATE POLICY notifications_mark ON notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND (SELECT has_app_access())) WITH CHECK (user_id = auth.uid());

-- ── 3. Row-level security: activity log and alerts ───────────
-- Older policies could still let everyone in: start clean
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT tablename, policyname FROM pg_policies
           WHERE schemaname = 'public' AND tablename IN ('alerts', 'audit_log') LOOP
    EXECUTE format('DROP POLICY %I ON %I', p.policyname, p.tablename);
  END LOOP;
END $$;

-- Activity log: Network Admins read it; nobody edits it from the browser.
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON audit_log FROM anon, authenticated;
GRANT SELECT ON audit_log TO authenticated;
DROP POLICY IF EXISTS audit_log_read ON audit_log;
CREATE POLICY audit_log_read ON audit_log FOR SELECT TO authenticated USING ((SELECT is_net_admin()));

-- Alerts: active accounts read them and may change only the handling columns.
-- The agent (service role) and the watchdog are not affected.
ALTER TABLE alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON alerts FROM anon, authenticated;
GRANT SELECT ON alerts TO authenticated;
GRANT UPDATE (acked, suppressed, resolved_at, resolved_by, resolution_notes) ON alerts TO authenticated;
DROP POLICY IF EXISTS alerts_read   ON alerts;
DROP POLICY IF EXISTS alerts_handle ON alerts;
CREATE POLICY alerts_read   ON alerts FOR SELECT TO authenticated USING ((SELECT has_app_access()));
CREATE POLICY alerts_handle ON alerts FOR UPDATE TO authenticated
  USING ((SELECT has_app_access())) WITH CHECK ((SELECT has_app_access()));

-- ── 4. Helpers (server and triggers only) ────────────────────
CREATE OR REPLACE FUNCTION activity_add(p_actor uuid, p_name text, p_action text, p_object text,
                                        p_before text DEFAULT '—', p_after text DEFAULT '—', p_alert bigint DEFAULT NULL)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER SET search_path = public
AS $$
  INSERT INTO audit_log (actor_id, user_name, user_ip, action, object_name, before_val, after_val, alert_id)
  VALUES (p_actor, COALESCE(NULLIF(p_name, ''), 'Unknown'), '—', p_action, p_object, p_before, p_after, p_alert)
  RETURNING id;
$$;

CREATE OR REPLACE FUNCTION notify_admins(p_severity text, p_title text, p_body text, p_link text, p_audit uuid, p_except uuid DEFAULT NULL)
RETURNS void
LANGUAGE sql
SECURITY DEFINER SET search_path = public
AS $$
  INSERT INTO notifications (user_id, severity, title, body, link, audit_id)
  SELECT id, p_severity, p_title, p_body, p_link, p_audit FROM profiles
  WHERE role = 'net_admin' AND email_verified_at IS NOT NULL AND NOT must_set_password
    AND id IS DISTINCT FROM p_except
  ON CONFLICT (user_id, audit_id) DO NOTHING;
$$;

REVOKE ALL ON FUNCTION activity_add(uuid, text, text, text, text, text, bigint)  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION notify_admins(text, text, text, text, uuid, uuid)         FROM PUBLIC, anon, authenticated;

-- ── 5. New accounts: invited by a Network Admin only ─────────
-- Name, role and building access come from the invitation, never from the
-- request. (The very first account of an empty system becomes Network Admin.)
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE inv account_invites%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM profiles) THEN
    INSERT INTO profiles (id, email, full_name, role, email_verified_at)
    VALUES (NEW.id, NEW.email, split_part(NEW.email, '@', 1), 'net_admin', NEW.email_confirmed_at);
    RETURN NEW;
  END IF;

  DELETE FROM account_invites
  WHERE email = lower(NEW.email) AND created_at > now() - interval '10 minutes'
  RETURNING * INTO inv;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Accounts can only be created by a Network Admin';   -- cancels the sign-up
  END IF;

  -- Must set a password no matter how the account was created
  INSERT INTO profiles (id, email, full_name, role, building_access, email_verified_at, must_set_password)
  VALUES (NEW.id, NEW.email, inv.full_name, inv.role, inv.building_access, NEW.email_confirmed_at, true);
  RETURN NEW;
END;
$$;

-- ── 6. Email verified / password set (Supabase Auth changes) ─
CREATE OR REPLACE FUNCTION handle_auth_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  p        profiles%ROWTYPE;
  verified boolean := OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL;
  pw       boolean := NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password
                      AND COALESCE(NEW.encrypted_password, '') <> ''
                      -- Only the account holder counts, i.e. after the email is verified.
                      -- Supabase itself writes a password while it accepts an invitation
                      -- link; that must not count as the person choosing one.
                      AND OLD.email_confirmed_at IS NOT NULL;
  entry    uuid;
BEGIN
  SELECT * INTO p FROM profiles WHERE id = NEW.id;      -- as it was before this change
  IF NOT FOUND THEN RETURN NEW; END IF;

  UPDATE profiles SET
    email               = COALESCE(NEW.email, email),
    email_verified_at   = NEW.email_confirmed_at,
    must_set_password   = CASE WHEN pw THEN false ELSE must_set_password END,
    password_changed_at = CASE WHEN pw THEN now() ELSE password_changed_at END
  WHERE id = NEW.id;

  -- A problem writing the log must never block setting up an account or resetting a password
  BEGIN
    IF verified THEN
      entry := activity_add(NEW.id, p.full_name, 'Email Verified', NEW.email, 'Not verified', 'Verified');
    END IF;

    IF pw THEN
      IF p.must_set_password THEN
        entry := activity_add(NEW.id, p.full_name, 'Account Setup Completed', NEW.email, 'Password not set', 'Active');
        PERFORM notify_admins('info', 'Account setup completed',
          p.full_name || ' (' || NEW.email || ') verified their email and set a password.',
          '/settings?tab=roles', entry, NEW.id);
      ELSE
        entry := activity_add(NEW.id, p.full_name, 'Password Changed', NEW.email);
        INSERT INTO notifications (user_id, severity, title, body, audit_id)
        VALUES (NEW.id, 'warn', 'Your password was changed',
          'If this was not you, reset your password now and tell a Network Admin.', entry)
        ON CONFLICT (user_id, audit_id) DO NOTHING;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'SecureNet account log: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_changed ON auth.users;
CREATE TRIGGER on_auth_user_changed
  AFTER UPDATE OF email, email_confirmed_at, encrypted_password ON auth.users
  FOR EACH ROW
  WHEN (OLD.email IS DISTINCT FROM NEW.email
     OR OLD.email_confirmed_at IS DISTINCT FROM NEW.email_confirmed_at
     OR OLD.encrypted_password IS DISTINCT FROM NEW.encrypted_password)
  EXECUTE FUNCTION handle_auth_change();

-- ── 7. Alert actions → activity log ──────────────────────────
-- Only what a signed-in person does. The agent raising or closing alerts is
-- already in `alerts`, so it is not copied here. A bulk action ("Acknowledge
-- all") is one entry.
CREATE OR REPLACE FUNCTION log_alert_actions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  who text;
  r   record;
BEGIN
  IF uid IS NULL THEN RETURN NULL; END IF;
  SELECT COALESCE(NULLIF(full_name, ''), email) INTO who FROM profiles WHERE id = uid;
  FOR r IN
    WITH c AS (
      SELECT n.id, n.title, n.resolution_notes,
        CASE WHEN o.resolved_at IS NOT NULL THEN 'Resolved' WHEN o.suppressed THEN 'Suppressed'
             WHEN o.acked THEN 'Acknowledged' ELSE 'Active' END AS was,
        CASE
          WHEN o.resolved_at IS NULL AND n.resolved_at IS NOT NULL THEN 'Alert Resolved'
          WHEN (o.resolved_at IS NOT NULL AND n.resolved_at IS NULL) OR (o.acked AND NOT n.acked) THEN 'Alert Reopened'
          WHEN NOT o.suppressed AND n.suppressed THEN 'Alert Suppressed'
          WHEN o.suppressed AND NOT n.suppressed THEN 'Alert Unsuppressed'
          WHEN NOT o.acked AND n.acked THEN 'Alert Acknowledged'
        END AS action
      FROM new_rows n JOIN old_rows o USING (id)
    )
    SELECT action, count(*) AS n, min(id) AS alert_id, min(title) AS title, min(was) AS was, min(resolution_notes) AS notes
    FROM c WHERE action IS NOT NULL GROUP BY action
  LOOP
    PERFORM activity_add(uid, who, r.action,
      CASE WHEN r.n = 1 THEN r.title ELSE r.n || ' alerts' END,
      CASE WHEN r.n = 1 THEN r.was ELSE '—' END,
      CASE WHEN r.n = 1 AND r.action = 'Alert Resolved' AND r.notes IS NOT NULL THEN 'Resolved: ' || left(r.notes, 300)
           WHEN r.action IN ('Alert Reopened', 'Alert Unsuppressed') THEN 'Active'
           ELSE replace(r.action, 'Alert ', '') END,
      CASE WHEN r.n = 1 THEN r.alert_id END);
  END LOOP;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS alerts_log_actions ON alerts;
CREATE TRIGGER alerts_log_actions
  AFTER UPDATE ON alerts
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION log_alert_actions();

-- ── 8. Bell and history: alerts + the user's own notifications ─
CREATE OR REPLACE FUNCTION notification_feed_rows(
  p_before          timestamptz DEFAULT NULL,
  p_severity        text        DEFAULT NULL,
  p_unread_only     boolean     DEFAULT false,
  p_include_cleared boolean     DEFAULT false
)
RETURNS TABLE (source text, id bigint, item jsonb, is_read boolean, cleared boolean, created_at timestamptz)
LANGUAGE sql STABLE
SECURITY INVOKER SET search_path = public
AS $$
  SELECT 'alert', r.id, r.alert, r.is_read, r.cleared, r.created_at
  FROM notification_rows(p_before, p_severity, p_unread_only, p_include_cleared) r
  UNION ALL
  SELECT 'account', n.id, to_jsonb(n) - 'user_id', s.is_read, n.cleared_at IS NOT NULL, n.created_at
  FROM notifications n
  CROSS JOIN LATERAL (SELECT n.read_at IS NOT NULL OR n.cleared_at IS NOT NULL OR n.created_at <= COALESCE(
    (SELECT read_before FROM notification_cursor WHERE user_id = auth.uid()), '-infinity'::timestamptz) AS is_read) s
  WHERE n.user_id = auth.uid()
    AND (p_before IS NULL OR n.created_at < p_before)
    AND (p_severity IS NULL OR n.severity = p_severity)
    AND (p_include_cleared OR n.cleared_at IS NULL)
    AND (NOT p_unread_only OR NOT s.is_read);
$$;

DROP FUNCTION IF EXISTS notification_feed(integer, integer, timestamptz, text, boolean, boolean);
CREATE OR REPLACE FUNCTION notification_feed(
  p_limit           integer     DEFAULT 20,
  p_offset          integer     DEFAULT 0,
  p_before          timestamptz DEFAULT NULL,
  p_severity        text        DEFAULT NULL,
  p_unread_only     boolean     DEFAULT false,
  p_include_cleared boolean     DEFAULT false
)
RETURNS TABLE (source text, id bigint, item jsonb, is_read boolean, cleared boolean)
LANGUAGE sql STABLE
SECURITY INVOKER SET search_path = public
AS $$
  SELECT r.source, r.id, r.item, r.is_read, r.cleared
  FROM notification_feed_rows(p_before, p_severity, p_unread_only, p_include_cleared) r
  ORDER BY r.created_at DESC, r.source, r.id DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 200) OFFSET GREATEST(p_offset, 0);
$$;

CREATE OR REPLACE FUNCTION notification_feed_count(
  p_before          timestamptz DEFAULT NULL,
  p_severity        text        DEFAULT NULL,
  p_unread_only     boolean     DEFAULT false,
  p_include_cleared boolean     DEFAULT false
)
RETURNS integer
LANGUAGE sql STABLE
SECURITY INVOKER SET search_path = public
AS $$
  SELECT count(*)::int FROM notification_feed_rows(p_before, p_severity, p_unread_only, p_include_cleared);
$$;

-- Same rule as before for alerts, plus the user's own unread notifications
CREATE OR REPLACE FUNCTION notification_unread_count()
RETURNS integer
LANGUAGE sql STABLE
SECURITY INVOKER SET search_path = public
AS $$
  SELECT CASE WHEN NOT has_notification_access() THEN 0 ELSE (
    SELECT count(*)::int FROM alerts a
    WHERE NOT a.suppressed
      AND a.created_at > GREATEST(
            COALESCE((SELECT read_before FROM notification_cursor WHERE user_id = auth.uid()), '-infinity'::timestamptz),
            now() - interval '7 days')
      AND NOT EXISTS (SELECT 1 FROM notification_reads r WHERE r.user_id = auth.uid() AND r.alert_id = a.id)
  ) + (
    SELECT count(*)::int FROM notifications n
    WHERE n.user_id = auth.uid() AND n.read_at IS NULL AND n.cleared_at IS NULL
      AND n.created_at > COALESCE((SELECT read_before FROM notification_cursor WHERE user_id = auth.uid()), '-infinity'::timestamptz)
  ) END;
$$;

REVOKE ALL ON FUNCTION notification_feed_rows(timestamptz, text, boolean, boolean)                  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION notification_feed(integer, integer, timestamptz, text, boolean, boolean)     FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION notification_feed_count(timestamptz, text, boolean, boolean)                 FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION notification_feed_rows(timestamptz, text, boolean, boolean)               TO authenticated;
GRANT EXECUTE ON FUNCTION notification_feed(integer, integer, timestamptz, text, boolean, boolean)  TO authenticated;
GRANT EXECUTE ON FUNCTION notification_feed_count(timestamptz, text, boolean, boolean)              TO authenticated;
GRANT EXECUTE ON FUNCTION has_app_access()                                                          TO authenticated, service_role;

-- ── 9. Live updates (row-level security applies to these too) ─
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['alerts', 'notifications', 'audit_log', 'notification_reads', 'notification_cursor'] LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE %I', t);
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
