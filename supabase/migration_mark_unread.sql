-- ─────────────────────────────────────────────────────────────
-- Notifications: "Mark as unread"
-- Run once in the Supabase SQL Editor, after migration_events.sql
-- (safe to run more than once).
--
-- Adds `marked_unread_at` to the per-user read state of network alerts
-- (notification_reads) and to account notifications (notifications).
-- A notification the user marked as unread counts as unread even when it is
-- older than 7 days or than their earlier "Mark all as read", until they:
--   • mark it as read again  (the app sets marked_unread_at back to NULL),
--   • clear it, or
--   • press "Mark all as read" afterwards (the cursor is newer than the mark).
-- Each user still sees and changes only their own rows (row-level security).
-- Re-creates, with the same signatures: notification_rows,
-- notification_feed_rows, notification_index, notification_unread_count.
-- If you ever run migration_accounts.sql or migration_events.sql again, run
-- this file again after them (they replace these functions).
-- ─────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF to_regprocedure('notification_index(timestamptz, text, boolean, boolean, integer)') IS NULL THEN
    RAISE EXCEPTION 'Run supabase/migration_events.sql first';
  END IF;
END $$;

BEGIN;

ALTER TABLE notification_reads ADD COLUMN IF NOT EXISTS marked_unread_at timestamptz;
ALTER TABLE notifications      ADD COLUMN IF NOT EXISTS marked_unread_at timestamptz;

-- Only the user's own rows can be changed (existing policies); on
-- `notifications` the browser may change these columns only.
GRANT UPDATE (read_at, cleared_at, marked_unread_at) ON notifications TO authenticated;

-- The few rows a user marked as unread, found without reading the rest
CREATE INDEX IF NOT EXISTS notification_reads_marked_idx ON notification_reads (user_id) WHERE marked_unread_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS notifications_marked_idx      ON notifications (user_id)      WHERE marked_unread_at IS NOT NULL;

-- ── Unread rule ──────────────────────────────────────────────
-- marked   = marked_unread_at is set, newer than "Mark all as read", not cleared
-- alert    : unread = marked OR (never read AND newer than max(cursor, 7 days ago))
-- account  : unread = marked OR (never read, not cleared AND newer than cursor)

-- Alerts with this user's state (history page and older callers)
CREATE OR REPLACE FUNCTION notification_rows(
  p_before          timestamptz DEFAULT NULL,
  p_severity        text        DEFAULT NULL,
  p_unread_only     boolean     DEFAULT false,
  p_include_cleared boolean     DEFAULT false
)
RETURNS TABLE (alert jsonb, is_read boolean, cleared boolean, created_at timestamptz, id bigint)
LANGUAGE sql STABLE
SECURITY INVOKER SET search_path = public
AS $$
  WITH c AS (SELECT COALESCE((SELECT read_before FROM notification_cursor WHERE user_id = auth.uid()), '-infinity'::timestamptz) AS cursor),
  me AS (SELECT cursor, GREATEST(cursor, now() - interval '7 days') AS read_before FROM c),
  n AS (
    SELECT a.*, r.read_at, r.cleared_at, r.marked_unread_at,
           NOT COALESCE(r.cleared_at IS NULL AND r.marked_unread_at > (SELECT cursor FROM me), false)
             AND (r.read_at IS NOT NULL OR a.created_at <= (SELECT read_before FROM me)) AS is_read
    FROM alerts a
    LEFT JOIN notification_reads r ON r.alert_id = a.id AND r.user_id = auth.uid()
    WHERE has_notification_access()
      AND NOT a.suppressed
      AND (p_before IS NULL OR a.created_at < p_before)
      AND (p_severity IS NULL OR a.severity = p_severity)
      AND (p_include_cleared OR r.cleared_at IS NULL)
  )
  SELECT to_jsonb(n) - 'read_at' - 'cleared_at' - 'marked_unread_at' - 'is_read', n.is_read, n.cleared_at IS NOT NULL, n.created_at, n.id
  FROM n
  WHERE NOT p_unread_only OR NOT n.is_read;
$$;

-- Alerts + the user's own notifications (reference version of notification_index)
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
  CROSS JOIN LATERAL (SELECT COALESCE((SELECT read_before FROM notification_cursor WHERE user_id = auth.uid()), '-infinity'::timestamptz) AS cursor) c
  CROSS JOIN LATERAL (SELECT
      NOT COALESCE(n.cleared_at IS NULL AND n.marked_unread_at > c.cursor, false)
        AND (n.read_at IS NOT NULL OR n.cleared_at IS NOT NULL OR n.created_at <= c.cursor) AS is_read) s
  WHERE n.user_id = auth.uid()
    AND (p_before IS NULL OR n.created_at < p_before)
    AND (p_severity IS NULL OR n.severity = p_severity)
    AND (p_include_cleared OR n.cleared_at IS NULL)
    AND (NOT p_unread_only OR NOT s.is_read);
$$;

-- The bell (used by notification_feed and notification_feed_count)
CREATE OR REPLACE FUNCTION notification_index(
  p_before timestamptz, p_severity text, p_unread_only boolean, p_include_cleared boolean, p_max integer DEFAULT NULL)
RETURNS TABLE (source text, id bigint, is_read boolean, cleared boolean, created_at timestamptz)
LANGUAGE sql STABLE
SECURITY INVOKER SET search_path = public
AS $$
  WITH c AS (SELECT COALESCE((SELECT read_before FROM notification_cursor WHERE user_id = auth.uid()), '-infinity'::timestamptz) AS cursor),
  me AS (SELECT cursor, GREATEST(cursor, now() - interval '7 days') AS read_before FROM c)
  (SELECT 'alert', a.id,
          NOT COALESCE(r.cleared_at IS NULL AND r.marked_unread_at > (SELECT cursor FROM me), false)
            AND (r.read_at IS NOT NULL OR a.created_at <= (SELECT read_before FROM me)),
          r.cleared_at IS NOT NULL, a.created_at
   FROM alerts a LEFT JOIN notification_reads r ON r.alert_id = a.id AND r.user_id = auth.uid()
   WHERE (SELECT has_notification_access()) AND NOT a.suppressed
     AND (p_before IS NULL OR a.created_at < p_before)
     AND (p_severity IS NULL OR a.severity = p_severity)
     AND (p_include_cleared OR r.cleared_at IS NULL)
     AND (NOT p_unread_only
          OR (r.read_at IS NULL AND a.created_at > (SELECT read_before FROM me))
          OR (r.cleared_at IS NULL AND r.marked_unread_at > (SELECT cursor FROM me)))
   ORDER BY a.created_at DESC, a.id DESC LIMIT p_max)
  UNION ALL
  (SELECT 'account', n.id,
          NOT COALESCE(n.cleared_at IS NULL AND n.marked_unread_at > (SELECT cursor FROM me), false)
            AND (n.read_at IS NOT NULL OR n.cleared_at IS NOT NULL OR n.created_at <= (SELECT cursor FROM me)),
          n.cleared_at IS NOT NULL, n.created_at
   FROM notifications n
   WHERE n.user_id = auth.uid()
     AND (p_before IS NULL OR n.created_at < p_before)
     AND (p_severity IS NULL OR n.severity = p_severity)
     AND (p_include_cleared OR n.cleared_at IS NULL)
     AND (NOT p_unread_only
          OR (n.read_at IS NULL AND n.cleared_at IS NULL AND n.created_at > (SELECT cursor FROM me))
          OR (n.cleared_at IS NULL AND n.marked_unread_at > (SELECT cursor FROM me)))
   ORDER BY n.created_at DESC, n.id DESC LIMIT p_max);
$$;

-- The red badge: same rule, counted
CREATE OR REPLACE FUNCTION notification_unread_count()
RETURNS integer
LANGUAGE sql STABLE
SECURITY INVOKER SET search_path = public
AS $$
  WITH c AS (SELECT COALESCE((SELECT read_before FROM notification_cursor WHERE user_id = auth.uid()), '-infinity'::timestamptz) AS cursor)
  SELECT CASE WHEN NOT has_notification_access() THEN 0 ELSE (
    -- never read, recent
    SELECT count(*)::int FROM alerts a
    WHERE NOT a.suppressed
      AND a.created_at > GREATEST((SELECT cursor FROM c), now() - interval '7 days')
      AND NOT EXISTS (SELECT 1 FROM notification_reads r WHERE r.user_id = auth.uid() AND r.alert_id = a.id)
  ) + (
    -- marked as unread (these have a read row, so they are not counted above)
    SELECT count(*)::int FROM notification_reads r JOIN alerts a ON a.id = r.alert_id
    WHERE r.user_id = auth.uid() AND NOT a.suppressed
      AND r.cleared_at IS NULL AND r.marked_unread_at > (SELECT cursor FROM c)
  ) + (
    SELECT count(*)::int FROM notifications n
    WHERE n.user_id = auth.uid() AND n.cleared_at IS NULL
      AND ((n.read_at IS NULL AND n.created_at > (SELECT cursor FROM c))
           OR n.marked_unread_at > (SELECT cursor FROM c))
  ) END;
$$;

-- Same privileges as before (CREATE OR REPLACE keeps them; repeated for clarity)
REVOKE ALL ON FUNCTION notification_feed_rows(timestamptz, text, boolean, boolean)            FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION notification_index(timestamptz, text, boolean, boolean, integer)       FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION notification_rows(timestamptz, text, boolean, boolean)              TO authenticated;
GRANT EXECUTE ON FUNCTION notification_feed_rows(timestamptz, text, boolean, boolean)         TO authenticated;
GRANT EXECUTE ON FUNCTION notification_index(timestamptz, text, boolean, boolean, integer)    TO authenticated;
GRANT EXECUTE ON FUNCTION notification_unread_count()                                         TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
