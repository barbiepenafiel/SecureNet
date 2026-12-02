-- ─────────────────────────────────────────────────────────────
-- One set of events for the activity log and the notifications
-- Run once in the Supabase SQL Editor, AFTER migration_accounts.sql and
-- migration_lockdown.sql (safe to run more than once).
--
--   • event_types    — every kind of event: label, category, severity and who
--                      is notified. Both views read it, so they can't drift.
--   • record_event() — the only way the server writes people's actions: the
--                      activity entry and its notifications in one step, and
--                      only once for the same event key (safe to retry).
--   • Network events (offline, back online, new device, high latency …) stay
--     in `alerts`, written by the agent. They are not copied: the activity
--     feed and the bell both read the same rows.
--   • The activity log becomes append-only.
-- No rows are deleted.
-- ─────────────────────────────────────────────────────────────

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.has_app_access()') IS NULL THEN
    RAISE EXCEPTION 'Run supabase/migration_accounts.sql first';
  END IF;
END $$;

-- ── 1. Catalog (same keys as lib/events.ts) ──────────────────
CREATE TABLE IF NOT EXISTS event_types (
  key      text PRIMARY KEY,
  label    text NOT NULL,
  category text NOT NULL CHECK (category IN ('network', 'alerts', 'users', 'devices', 'settings', 'other')),
  severity text NOT NULL CHECK (severity IN ('crit', 'warn', 'info')),
  -- who gets a notification: every active user · Network Admins · the person it is about · nobody
  notify   text NOT NULL CHECK (notify IN ('everyone', 'admins', 'target', 'none'))
);
INSERT INTO event_types (key, label, category, severity, notify) VALUES
  ('device.offline',            'Device Offline',           'network',  'crit', 'everyone'),
  ('device.online',             'Device Back Online',       'network',  'info', 'everyone'),
  ('device.unreachable',        'Device Unreachable',       'network',  'warn', 'everyone'),
  ('device.reachable',          'Device Reachable Again',   'network',  'info', 'everyone'),
  ('device.discovered',         'New Device Discovered',    'network',  'info', 'everyone'),
  ('device.latency',            'High Latency',             'network',  'warn', 'everyone'),
  ('device.flapping',           'Device Flapping',          'network',  'warn', 'everyone'),
  ('device.resource',           'High CPU or Memory',       'network',  'warn', 'everyone'),
  ('snmp.offline',              'SNMP Not Responding',      'network',  'crit', 'everyone'),
  ('snmp.online',               'SNMP Responding Again',    'network',  'info', 'everyone'),
  ('agent.offline',             'Monitoring Agent Offline', 'network',  'crit', 'everyone'),
  ('alert.raised',              'Alert Raised',             'network',  'warn', 'everyone'),
  ('alert.acknowledged',        'Alert Acknowledged',       'alerts',   'info', 'none'),
  ('alert.resolved',            'Alert Resolved',           'alerts',   'info', 'none'),
  ('alert.reopened',            'Alert Reopened',           'alerts',   'info', 'none'),
  ('alert.suppressed',          'Alert Suppressed',         'alerts',   'info', 'none'),
  ('alert.unsuppressed',        'Alert Unsuppressed',       'alerts',   'info', 'none'),
  ('account.invited',           'User Invited',             'users',    'info', 'none'),
  ('account.invite_resent',     'Setup Email Resent',       'users',    'info', 'none'),
  ('account.email_verified',    'Email Verified',           'users',    'info', 'none'),
  ('account.setup_completed',   'Account Setup Completed',  'users',    'info', 'admins'),
  ('account.role_changed',      'Role Changed',             'users',    'warn', 'target'),
  ('account.updated',           'User Updated',             'users',    'info', 'none'),
  ('account.removed',           'User Removed',             'users',    'warn', 'none'),
  ('security.password_changed', 'Password Changed',         'users',    'warn', 'target'),
  ('inventory.device_added',    'Device Added',             'devices',  'info', 'none'),
  ('inventory.device_updated',  'Device Updated',           'devices',  'info', 'none'),
  ('inventory.snmp_changed',    'SNMP Settings Changed',    'devices',  'info', 'none'),
  ('settings.building_added',   'Building Added',           'settings', 'info', 'none'),
  ('settings.building_renamed', 'Building Renamed',         'settings', 'info', 'none'),
  ('settings.building_deleted', 'Building Deleted',         'settings', 'info', 'none'),
  ('settings.threshold_changed','Threshold Changed',        'settings', 'info', 'none'),
  ('other',                     'Other',                    'other',    'info', 'none')
ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, category = EXCLUDED.category,
  severity = EXCLUDED.severity, notify = EXCLUDED.notify;

ALTER TABLE event_types ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON event_types FROM anon, authenticated;
GRANT SELECT ON event_types TO authenticated;
GRANT ALL ON event_types TO service_role;
DROP POLICY IF EXISTS event_types_read ON event_types;
CREATE POLICY event_types_read ON event_types FOR SELECT TO authenticated USING ((SELECT has_app_access()));

-- Alert title → event (the titles the agent, the SNMP monitor and the watchdog write)
CREATE OR REPLACE FUNCTION alert_event_type(p_title text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN p_title = 'Monitoring agent is offline'                 THEN 'agent.offline'
    WHEN p_title LIKE '% is not responding to SNMP'              THEN 'snmp.offline'
    WHEN p_title LIKE '% is responding to SNMP again'            THEN 'snmp.online'
    WHEN p_title LIKE '% connected (new device)'                 THEN 'device.discovered'
    WHEN p_title LIKE '% is back online'                         THEN 'device.online'
    WHEN p_title LIKE '% is reachable again'                     THEN 'device.reachable'
    WHEN p_title LIKE '% is offline'                             THEN 'device.offline'
    WHEN p_title LIKE '% unreachable'                            THEN 'device.unreachable'
    WHEN p_title LIKE '% is flapping'                            THEN 'device.flapping'
    WHEN p_title LIKE '% high latency'                           THEN 'device.latency'
    WHEN p_title LIKE '% cpu at %' OR p_title LIKE '% memory at %' THEN 'device.resource'
    ELSE 'alert.raised' END;
$$;

-- Action text → event, for entries written before this migration
CREATE OR REPLACE FUNCTION audit_event_type(p_action text)
RETURNS text LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE
    WHEN p_action = 'User Added'               THEN 'account.invited'
    WHEN p_action LIKE 'Device added%'         THEN 'inventory.device_added'
    WHEN p_action LIKE 'Device updated%'       THEN 'inventory.device_updated'
    WHEN p_action = 'SNMP settings changed'    THEN 'inventory.snmp_changed'
    ELSE COALESCE((SELECT key FROM event_types WHERE label = p_action), 'other') END;
$$;

-- ── 2. Columns ───────────────────────────────────────────────
DROP TRIGGER IF EXISTS audit_log_append_only ON audit_log;   -- while the old rows get their type
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS event_type text REFERENCES event_types(key);
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS event_key  text;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS metadata   jsonb NOT NULL DEFAULT '{}'::jsonb;
UPDATE audit_log SET event_type = audit_event_type(action) WHERE event_type IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS audit_log_event_key_idx ON audit_log (event_key) WHERE event_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS audit_log_type_time_idx        ON audit_log (event_type, logged_at DESC);

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS event_type  text REFERENCES event_types(key);
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS entity_type text;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS entity_id   text;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS metadata    jsonb NOT NULL DEFAULT '{}'::jsonb;
UPDATE notifications n SET event_type = a.event_type FROM audit_log a WHERE a.id = n.audit_id AND n.event_type IS NULL;
-- The bell's unread count for one user
CREATE INDEX IF NOT EXISTS notifications_unread_idx ON notifications (user_id, created_at DESC)
  WHERE read_at IS NULL AND cleared_at IS NULL;

-- Context never holds secrets (checked by key name, at any depth)
CREATE OR REPLACE FUNCTION is_safe_metadata(m jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT jsonb_typeof(m) = 'object' AND length(m::text) <= 4000
     AND m::text !~* '"[^"]*(password|passwd|token|secret|api_?key|community|cookie|otp)[^"]*"\s*:';
$$;
ALTER TABLE audit_log     DROP CONSTRAINT IF EXISTS audit_log_metadata_safe;
ALTER TABLE audit_log     ADD  CONSTRAINT audit_log_metadata_safe     CHECK (is_safe_metadata(metadata));
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_metadata_safe;
ALTER TABLE notifications ADD  CONSTRAINT notifications_metadata_safe CHECK (is_safe_metadata(metadata));

-- ── 3. The one writer ────────────────────────────────────────
-- Writes the activity entry and, from event_types.notify, its notifications.
-- The same p_key again changes nothing and returns the first entry's id.
CREATE OR REPLACE FUNCTION record_event(
  p_type       text,
  p_object     text,
  p_actor      uuid   DEFAULT NULL,
  p_actor_name text   DEFAULT NULL,
  p_ip         text   DEFAULT NULL,
  p_before     text   DEFAULT NULL,
  p_after      text   DEFAULT NULL,
  p_key        text   DEFAULT NULL,
  p_alert      bigint DEFAULT NULL,
  p_target     uuid   DEFAULT NULL,
  p_title      text   DEFAULT NULL,
  p_body       text   DEFAULT NULL,
  p_link       text   DEFAULT NULL,
  p_metadata   jsonb  DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  t     event_types%ROWTYPE;
  entry uuid;
BEGIN
  SELECT * INTO t FROM event_types WHERE key = p_type;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown event type %', p_type; END IF;

  INSERT INTO audit_log (event_type, event_key, actor_id, user_name, user_ip, action, object_name, before_val, after_val, alert_id, metadata)
  VALUES (t.key, p_key, p_actor, COALESCE(NULLIF(p_actor_name, ''), 'System'), COALESCE(NULLIF(p_ip, ''), '—'), t.label, p_object,
          COALESCE(p_before, '—'), COALESCE(p_after, '—'), p_alert, p_metadata)
  ON CONFLICT (event_key) WHERE event_key IS NOT NULL DO NOTHING
  RETURNING id INTO entry;

  IF entry IS NULL THEN                                  -- a retry
    SELECT id INTO entry FROM audit_log WHERE event_key = p_key;
    RETURN entry;
  END IF;

  INSERT INTO notifications (user_id, event_type, severity, title, body, link, entity_type, entity_id, metadata, audit_id)
  SELECT p.id, t.key, t.severity, COALESCE(p_title, t.label), p_body, p_link,
         CASE WHEN p_alert IS NOT NULL THEN 'alert' WHEN t.category = 'users' THEN 'user' END,
         COALESCE(p_alert::text, CASE WHEN t.category = 'users' THEN COALESCE(p_target, p_actor)::text END),
         p_metadata, entry
  FROM profiles p
  WHERE (t.notify = 'target' AND p.id = p_target)
     OR (t.notify IN ('admins', 'everyone') AND (t.notify = 'everyone' OR p.role = 'net_admin')
         AND p.email_verified_at IS NOT NULL AND NOT p.must_set_password AND p.id IS DISTINCT FROM p_actor)
  ON CONFLICT (user_id, audit_id) DO NOTHING;

  RETURN entry;
END;
$$;
REVOKE ALL ON FUNCTION record_event(text, text, uuid, text, text, text, text, text, bigint, uuid, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION record_event(text, text, uuid, text, text, text, text, text, bigint, uuid, text, text, text, jsonb) TO service_role;

-- Anything still inserted directly gets its type here
CREATE OR REPLACE FUNCTION audit_log_set_type()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.event_type := COALESCE(NEW.event_type, audit_event_type(NEW.action));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS audit_log_set_type ON audit_log;
CREATE TRIGGER audit_log_set_type BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_set_type();

-- ── 4. Append-only ───────────────────────────────────────────
-- Entries are never edited or deleted, by anyone. Only exception: a removed
-- user or alert is un-linked (the entry keeps the name it was written with).
CREATE OR REPLACE FUNCTION audit_log_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND to_jsonb(NEW) - 'actor_id' - 'alert_id' = to_jsonb(OLD) - 'actor_id' - 'alert_id'
     AND (NEW.actor_id IS NULL OR NEW.actor_id = OLD.actor_id)
     AND (NEW.alert_id IS NULL OR NEW.alert_id = OLD.alert_id) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The activity log is append-only';
END $$;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
DROP TRIGGER IF EXISTS audit_log_no_truncate ON audit_log;
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_append_only();

-- ── 5. Writers in the database use record_event ──────────────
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
      PERFORM record_event('account.email_verified', NEW.email, NEW.id, p.full_name,
        p_before => 'Not verified', p_after => 'Verified', p_target => NEW.id,
        p_key => 'account.email_verified:' || NEW.id || ':' || extract(epoch FROM NEW.email_confirmed_at));
    END IF;
    IF pw THEN
      IF p.must_set_password THEN
        PERFORM record_event('account.setup_completed', NEW.email, NEW.id, p.full_name,
          p_before => 'Password not set', p_after => 'Active', p_target => NEW.id,
          p_body => p.full_name || ' (' || NEW.email || ') verified their email and set a password.',
          p_link => '/settings?tab=roles', p_key => 'account.setup_completed:' || NEW.id || ':' || txid_current());
      ELSE
        PERFORM record_event('security.password_changed', NEW.email, NEW.id, p.full_name, p_target => NEW.id,
          p_title => 'Your password was changed',
          p_body => 'If this was not you, reset your password now and tell a Network Admin.',
          p_key => 'security.password_changed:' || NEW.id || ':' || txid_current());
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'SecureNet account log: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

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
  IF uid IS NULL THEN RETURN NULL; END IF;               -- the agent: already in `alerts`
  SELECT COALESCE(NULLIF(full_name, ''), email) INTO who FROM profiles WHERE id = uid;
  FOR r IN
    WITH c AS (
      SELECT n.id, n.title, n.resolution_notes,
        CASE WHEN o.resolved_at IS NOT NULL THEN 'Resolved' WHEN o.suppressed THEN 'Suppressed'
             WHEN o.acked THEN 'Acknowledged' ELSE 'Active' END AS was,
        CASE
          WHEN o.resolved_at IS NULL AND n.resolved_at IS NOT NULL THEN 'alert.resolved'
          WHEN (o.resolved_at IS NOT NULL AND n.resolved_at IS NULL) OR (o.acked AND NOT n.acked) THEN 'alert.reopened'
          WHEN NOT o.suppressed AND n.suppressed THEN 'alert.suppressed'
          WHEN o.suppressed AND NOT n.suppressed THEN 'alert.unsuppressed'
          WHEN NOT o.acked AND n.acked THEN 'alert.acknowledged'
        END AS type
      FROM new_rows n JOIN old_rows o USING (id)
    )
    SELECT type, count(*) AS n, min(id) AS alert_id, min(title) AS title, min(was) AS was, min(resolution_notes) AS notes
    FROM c WHERE type IS NOT NULL GROUP BY type
  LOOP
    PERFORM record_event(r.type,
      CASE WHEN r.n = 1 THEN r.title ELSE r.n || ' alerts' END, uid, who,
      p_before => CASE WHEN r.n = 1 THEN r.was END,
      p_after  => CASE WHEN r.n = 1 AND r.type = 'alert.resolved' AND r.notes IS NOT NULL THEN 'Resolved: ' || left(r.notes, 300)
                       WHEN r.type IN ('alert.reopened', 'alert.unsuppressed') THEN 'Active'
                       ELSE initcap(split_part(r.type, '.', 2)) END,
      p_alert  => CASE WHEN r.n = 1 THEN r.alert_id END,
      p_metadata => jsonb_build_object('count', r.n));
  END LOOP;
  RETURN NULL;
END;
$$;

-- ── 6. Activity feed (Network Admins) ────────────────────────
-- People's actions (audit_log) and network events (alerts), newest first.
-- Row-level security applies: it runs as the caller.
CREATE OR REPLACE FUNCTION activity_notified(p_audit uuid)
RETURNS integer
LANGUAGE sql STABLE
SECURITY DEFINER SET search_path = public
AS $$ SELECT CASE WHEN is_net_admin() THEN (SELECT count(*)::int FROM notifications WHERE audit_id = p_audit) END; $$;

CREATE OR REPLACE FUNCTION activity_feed(
  p_limit    integer     DEFAULT 25,
  p_offset   integer     DEFAULT 0,
  p_category text        DEFAULT NULL,
  p_search   text        DEFAULT NULL,
  p_since    timestamptz DEFAULT NULL,
  p_entry    text        DEFAULT NULL      -- one entry: 'audit-<uuid>' or 'alert-<id>'
)
RETURNS TABLE (key text, event_type text, label text, category text, severity text, happened_at timestamptz,
               actor text, ip text, object text, detail text, before_val text, after_val text, alert jsonb, notified integer)
LANGUAGE sql STABLE
SECURITY INVOKER SET search_path = public
AS $$
  WITH lim AS (SELECT LEAST(GREATEST(p_limit, 1), 100) AS n, LEAST(GREATEST(p_offset, 0), 100000) AS o),
  s AS (SELECT '%' || replace(replace(replace(NULLIF(btrim(p_search), ''), '\', '\\'), '%', '\%'), '_', '\_') || '%' AS q),
  a AS (
    SELECT 'audit-' || l.id AS key, t.key AS type, t.label, t.category, t.severity, l.logged_at AS at,
           l.user_name, l.user_ip, l.object_name, NULL::text AS detail, l.before_val, l.after_val, l.alert_id, l.id AS audit_id
    FROM audit_log l JOIN event_types t ON t.key = COALESCE(l.event_type, 'other')
    WHERE (p_category IS NULL OR t.category = p_category)
      AND (p_since IS NULL OR l.logged_at >= p_since)
      AND (p_entry IS NULL OR 'audit-' || l.id = p_entry)
      AND ((SELECT q FROM s) IS NULL OR l.user_name ILIKE (SELECT q FROM s) OR t.label ILIKE (SELECT q FROM s) OR l.object_name ILIKE (SELECT q FROM s))
    ORDER BY l.logged_at DESC, l.id DESC LIMIT (SELECT n + o FROM lim)
  ),
  b AS (
    SELECT 'alert-' || x.id, t.key, t.label, t.category, x.severity, x.created_at,
           'Monitoring agent'::text, NULL::text, x.title, x.root_cause, NULL::text, NULL::text, x.id, NULL::uuid
    FROM alerts x JOIN event_types t ON t.key = alert_event_type(x.title)
    WHERE (p_category IS NULL OR p_category = 'network')
      AND (p_since IS NULL OR x.created_at >= p_since)
      AND (p_entry IS NULL OR 'alert-' || x.id = p_entry)
      AND ((SELECT q FROM s) IS NULL OR x.title ILIKE (SELECT q FROM s) OR t.label ILIKE (SELECT q FROM s) OR x.device_ip ILIKE (SELECT q FROM s))
    ORDER BY x.created_at DESC, x.id DESC LIMIT (SELECT n + o FROM lim)
  ),
  page AS (
    SELECT * FROM (SELECT * FROM a UNION ALL SELECT * FROM b) u
    ORDER BY at DESC, key DESC LIMIT (SELECT n FROM lim) OFFSET (SELECT o FROM lim)
  )
  SELECT p.key, p.type, p.label, p.category, p.severity, p.at, p.user_name, p.user_ip, p.object_name, p.detail, p.before_val, p.after_val,
         CASE WHEN al.id IS NOT NULL THEN jsonb_build_object('id', al.id, 'severity', al.severity, 'title', al.title,
           'resolved_at', al.resolved_at, 'suppressed', al.suppressed, 'device_name', al.device_name, 'device_ip', al.device_ip) END,
         activity_notified(p.audit_id)
  FROM page p LEFT JOIN alerts al ON al.id = p.alert_id
  WHERE (SELECT is_net_admin())
  ORDER BY p.at DESC, p.key DESC;
$$;

CREATE OR REPLACE FUNCTION activity_count(
  p_category text DEFAULT NULL, p_search text DEFAULT NULL, p_since timestamptz DEFAULT NULL)
RETURNS integer
LANGUAGE sql STABLE
SECURITY INVOKER SET search_path = public
AS $$
  WITH s AS (SELECT '%' || replace(replace(replace(NULLIF(btrim(p_search), ''), '\', '\\'), '%', '\%'), '_', '\_') || '%' AS q)
  SELECT CASE WHEN NOT (SELECT is_net_admin()) THEN 0 ELSE (
    SELECT count(*)::int FROM audit_log l JOIN event_types t ON t.key = COALESCE(l.event_type, 'other')
    WHERE (p_category IS NULL OR t.category = p_category) AND (p_since IS NULL OR l.logged_at >= p_since)
      AND ((SELECT q FROM s) IS NULL OR l.user_name ILIKE (SELECT q FROM s) OR t.label ILIKE (SELECT q FROM s) OR l.object_name ILIKE (SELECT q FROM s))
  ) + (
    SELECT count(*)::int FROM alerts x
    WHERE (p_category IS NULL OR p_category = 'network') AND (p_since IS NULL OR x.created_at >= p_since)
      AND ((SELECT q FROM s) IS NULL OR x.title ILIKE (SELECT q FROM s) OR x.device_ip ILIKE (SELECT q FROM s)
           OR (SELECT label FROM event_types WHERE key = alert_event_type(x.title)) ILIKE (SELECT q FROM s))
  ) END;
$$;

-- The bell: same rules as before, but finds the rows first and reads only the
-- ones shown (p_max per source; NULL = all, for counting)
CREATE OR REPLACE FUNCTION notification_index(
  p_before timestamptz, p_severity text, p_unread_only boolean, p_include_cleared boolean, p_max integer DEFAULT NULL)
RETURNS TABLE (source text, id bigint, is_read boolean, cleared boolean, created_at timestamptz)
LANGUAGE sql STABLE
SECURITY INVOKER SET search_path = public
AS $$
  WITH c AS (SELECT COALESCE((SELECT read_before FROM notification_cursor WHERE user_id = auth.uid()), '-infinity'::timestamptz) AS cursor),
  me AS (SELECT cursor, GREATEST(cursor, now() - interval '7 days') AS read_before FROM c)
  (SELECT 'alert', a.id, r.read_at IS NOT NULL OR a.created_at <= (SELECT read_before FROM me), r.cleared_at IS NOT NULL, a.created_at
   FROM alerts a LEFT JOIN notification_reads r ON r.alert_id = a.id AND r.user_id = auth.uid()
   WHERE (SELECT has_notification_access()) AND NOT a.suppressed
     AND (p_before IS NULL OR a.created_at < p_before)
     AND (p_severity IS NULL OR a.severity = p_severity)
     AND (p_include_cleared OR r.cleared_at IS NULL)
     AND (NOT p_unread_only OR (r.read_at IS NULL AND a.created_at > (SELECT read_before FROM me)))
   ORDER BY a.created_at DESC, a.id DESC LIMIT p_max)
  UNION ALL
  (SELECT 'account', n.id, n.read_at IS NOT NULL OR n.cleared_at IS NOT NULL OR n.created_at <= (SELECT cursor FROM me), n.cleared_at IS NOT NULL, n.created_at
   FROM notifications n
   WHERE n.user_id = auth.uid()
     AND (p_before IS NULL OR n.created_at < p_before)
     AND (p_severity IS NULL OR n.severity = p_severity)
     AND (p_include_cleared OR n.cleared_at IS NULL)
     AND (NOT p_unread_only OR (n.read_at IS NULL AND n.cleared_at IS NULL AND n.created_at > (SELECT cursor FROM me)))
   ORDER BY n.created_at DESC, n.id DESC LIMIT p_max);
$$;

DROP FUNCTION IF EXISTS notification_feed(integer, integer, timestamptz, text, boolean, boolean);
CREATE FUNCTION notification_feed(
  p_limit           integer     DEFAULT 20,
  p_offset          integer     DEFAULT 0,
  p_before          timestamptz DEFAULT NULL,
  p_severity        text        DEFAULT NULL,
  p_unread_only     boolean     DEFAULT false,
  p_include_cleared boolean     DEFAULT false
)
RETURNS TABLE (source text, id bigint, item jsonb, is_read boolean, cleared boolean, event_type text, label text)
LANGUAGE sql STABLE
SECURITY INVOKER SET search_path = public
AS $$
  WITH x AS (
    SELECT * FROM notification_index(p_before, p_severity, p_unread_only, p_include_cleared,
                                     LEAST(GREATEST(p_limit, 1), 200) + GREATEST(p_offset, 0))
    ORDER BY created_at DESC, source, id DESC
    LIMIT LEAST(GREATEST(p_limit, 1), 200) OFFSET GREATEST(p_offset, 0)
  )
  SELECT x.source, x.id, COALESCE(to_jsonb(a), to_jsonb(n) - 'user_id'), x.is_read, x.cleared, t.key, t.label
  FROM x
  LEFT JOIN alerts a        ON x.source = 'alert'   AND a.id = x.id
  LEFT JOIN notifications n ON x.source = 'account' AND n.id = x.id
  LEFT JOIN event_types t   ON t.key = CASE x.source WHEN 'alert' THEN alert_event_type(a.title) ELSE n.event_type END
  ORDER BY x.created_at DESC, x.source, x.id DESC;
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
  SELECT count(*)::int FROM notification_index(p_before, p_severity, p_unread_only, p_include_cleared);
$$;

REVOKE ALL ON FUNCTION notification_index(timestamptz, text, boolean, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION notification_index(timestamptz, text, boolean, boolean, integer) TO authenticated;
REVOKE ALL ON FUNCTION notification_feed(integer, integer, timestamptz, text, boolean, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION activity_feed(integer, integer, text, text, timestamptz, text)           FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION activity_count(text, text, timestamptz)                                  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION activity_notified(uuid)                                                  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION notification_feed(integer, integer, timestamptz, text, boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION activity_feed(integer, integer, text, text, timestamptz, text)           TO authenticated;
GRANT EXECUTE ON FUNCTION activity_count(text, text, timestamptz)                                  TO authenticated;
GRANT EXECUTE ON FUNCTION activity_notified(uuid)                                                  TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
