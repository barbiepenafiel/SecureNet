-- ─────────────────────────────────────────────────────────────
-- Invited people must choose a password before they can use SecureNet
-- Run once in the Supabase SQL Editor (safe to run more than once).
--
-- FIXES: when someone opened an invitation link, Supabase wrote a password
-- for the account itself, and SecureNet took that as "the person chose a
-- password". Invited accounts became active without ever setting one.
-- Now only a password set after the email is verified counts.
-- (The same change is in migration_accounts.sql and migration_events.sql.)
-- ─────────────────────────────────────────────────────────────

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

-- Accounts invited before this fix that never chose a password: they choose
-- one the next time they open SecureNet. (Accounts that existed before
-- invitations, or whose holder has set a password, are not affected.)
UPDATE profiles p SET must_set_password = true
FROM auth.users u
WHERE u.id = p.id
  AND u.invited_at IS NOT NULL
  AND NOT p.must_set_password
  AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.actor_id = p.id
                  AND a.event_type IN ('account.setup_completed', 'security.password_changed'));
