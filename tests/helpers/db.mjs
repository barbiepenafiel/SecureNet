// The real migrations on an in-memory Postgres, with a small stand-in for
// Supabase (roles, auth.users, auth.uid(), realtime publication).
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'

const sql = name => fs.readFileSync(new URL(`../../supabase/${name}`, import.meta.url), 'utf8')

export async function createDb() {
  const db = new PGlite()
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, encrypted_password text,
      email_confirmed_at timestamptz, invited_at timestamptz, raw_user_meta_data jsonb DEFAULT '{}');
    CREATE TABLE auth.sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      created_at timestamptz DEFAULT now(), user_agent text, ip inet);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
    CREATE PUBLICATION supabase_realtime WITH (publish_generated_columns = stored);`)
  await db.exec(sql('schema.sql'))
  await db.exec(sql('alert_enhancements.sql').split('-- ── Alert configuration')[0])
  for (const f of ['migration_alert_details.sql', 'migration_pagination.sql', 'migration_alerts_realtime.sql']) await db.exec(sql(f))
  // Tables of other migrations that these ones touch
  await db.exec(`
    CREATE TABLE agent_status (id text, last_seen timestamptz); CREATE TABLE agent_jobs (type text);
    CREATE TABLE latency_samples (device_id uuid, device_name text, ip text, status text, latency_ms int, sampled_at timestamptz);
    CREATE TABLE report_snapshots (id uuid, emailed_at timestamptz, emailed_to text);
    CREATE TABLE status_events (id bigserial PRIMARY KEY, device_name text);
    CREATE TABLE scan_results (ip text); CREATE TABLE traffic_samples (device_name text);
    INSERT INTO auth.users (email, email_confirmed_at, encrypted_password) VALUES ('admin@x.y', now(), 'a'), ('staff@x.y', now(), 'b');`)
  await db.exec(sql('roles.sql'))
  await db.exec(`UPDATE profiles SET role = 'net_admin', full_name = 'Ana' WHERE email = 'admin@x.y'`)
  for (const f of ['migration_objectives.sql', 'migration_notifications.sql']) await db.exec(sql(f))
  await db.exec(`
    ALTER TABLE devices ENABLE ROW LEVEL SECURITY; CREATE POLICY devices_read ON devices FOR SELECT TO authenticated USING (true);
    INSERT INTO devices (name, type, ip, location) VALUES ('r', 'Router', '1.1.1.1', 'A');
    INSERT INTO audit_log (user_name, user_ip, action, object_name) VALUES ('Admin', '::1', 'User Added', 'old@x.y'), ('Admin', '::1', 'Something old', 'x');
    INSERT INTO config_backups (device_name, content) VALUES ('r', 'config');
    INSERT INTO maintenance_windows (name, devices, starts_at, ends_at) VALUES ('w', 'r', now(), now());
    INSERT INTO lifecycle (device_name, model, firmware, latest_fw) VALUES ('r', 'm', '1', '1');
    INSERT INTO clients (hostname, mac, ip, building) VALUES ('h', 'm', '1', 'b');
    INSERT INTO sla_data (device_name, building, uptime_pct, downtime) VALUES ('r', 'b', 99, '0');
    INSERT INTO status_events (device_name) VALUES ('r'); INSERT INTO report_snapshots DEFAULT VALUES;
    INSERT INTO scan_results VALUES ('1'); INSERT INTO traffic_samples VALUES ('r');
    -- leftovers that must not keep a table open
    CREATE POLICY "Allow all" ON alerts FOR ALL USING (true); CREATE POLICY "Allow all" ON audit_log FOR ALL USING (true);
    CREATE POLICY "Allow all" ON config_backups FOR ALL USING (true);`)

  const q = async (s, p) => (await db.query(s, p)).rows
  const id = async email => (await q('SELECT id FROM auth.users WHERE email = $1', [email]))[0]?.id
  // → { rows, affectedRows } or { err }
  const as = async (role, uid, s) => {
    await db.exec(`SET request.uid = '${uid ?? ''}'; SET ROLE ${role}`)
    try { return await db.query(s) } catch (e) { return { err: e.message } } finally { await db.exec(`RESET ROLE; SET request.uid = ''`) }
  }
  const attempt = async s => { try { await db.exec(s); return null } catch (e) { await db.exec('ROLLBACK').catch(() => {}); return e.message } }
  const invite = async (email, role = 'it_staff') => {
    await db.exec(`INSERT INTO account_invites (email, full_name, role, building_access) VALUES ('${email}', 'Ivy', '${role}', 'Main')`)
    await db.exec(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ('${email}', '{"role":"net_admin","full_name":"Fake"}')`)
    return id(email)
  }
  return { db, q, id, as, attempt, invite, sql, migrate: f => db.exec(sql(f)) }
}
