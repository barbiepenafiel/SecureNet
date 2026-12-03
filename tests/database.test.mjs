// Account states, access rules and event recording, on the real migrations
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { createDb } from './helpers/db.mjs'

let t, admin, staff
before(async () => {
  t = await createDb()
  assert.match(await t.attempt(t.sql('migration_lockdown.sql')), /migration_accounts/, 'lockdown refuses to run first')
  // Twice each: every file must be safe to run again
  assert.match(await t.attempt(t.sql('migration_mark_unread.sql')), /migration_events/, 'mark-unread refuses to run first')
  for (const f of ['migration_accounts.sql', 'migration_lockdown.sql', 'migration_events.sql', 'migration_signins.sql', 'migration_mark_unread.sql']) { await t.migrate(f); await t.migrate(f) }
  await t.migrate('migration_accounts.sql'); await t.migrate('migration_events.sql'); await t.migrate('migration_mark_unread.sql')
  admin = await t.id('admin@x.y'); staff = await t.id('staff@x.y')
})
const rows = async (uid, s) => (await t.as('authenticated', uid, s)).rows
const refused = async (role, uid, s) => {
  const r = await t.as(role, uid, s)
  assert.ok(r.err || r.affectedRows === 0, `allowed: ${role} ${s}`)
}

// ── Accounts ─────────────────────────────────────────────────
test('existing accounts keep working', async () => {
  assert.equal((await rows(staff, 'SELECT * FROM devices')).length, 1)
  assert.equal((await rows(admin, 'SELECT is_net_admin() x'))[0].x, true)
})

test('nobody can create their own account', async () => {
  const signUp = `INSERT INTO auth.users (email, encrypted_password, email_confirmed_at, raw_user_meta_data) VALUES ('evil@x.y', 'p', now(), '{"role":"net_admin"}')`
  assert.match(await t.attempt(signUp), /only be created by a Network Admin/)
  assert.equal(await t.id('evil@x.y'), undefined)
  for (const role of ['anon', 'authenticated']) {
    await refused(role, staff, `INSERT INTO account_invites (email, full_name, role) VALUES ('evil@x.y', 'E', 'net_admin')`)
    assert.ok((await t.as(role, staff, 'SELECT * FROM account_invites')).err)
  }
  await t.db.exec(`INSERT INTO account_invites (email, full_name, role, created_at) VALUES ('evil@x.y', 'E', 'it_staff', now() - interval '11 minutes')`)
  assert.ok(await t.attempt(signUp), 'an old invitation row is not enough')
  await t.db.exec('DELETE FROM account_invites')
})

test('an invited account: verify email → set password → access', async () => {
  const u = await t.invite('new@x.y', 'net_admin')
  const p = async () => (await t.q('SELECT * FROM profiles WHERE id = $1', [u]))[0]
  assert.equal((await t.q('SELECT * FROM account_invites')).length, 0, 'used up')
  assert.deepEqual([(await p()).full_name, (await p()).building_access, (await p()).must_set_password, (await p()).email_verified_at], ['Ivy', 'Main', true, null])
  const locked = async () => {
    for (const table of ['devices', 'alerts', 'audit_log', 'notifications', 'config_backups']) assert.equal((await rows(u, `SELECT * FROM ${table}`)).length, 0, table)
    assert.equal((await rows(u, 'SELECT is_net_admin() x'))[0].x, false)
    assert.equal((await rows(u, 'SELECT * FROM notification_feed()')).length, 0)
    assert.equal((await rows(u, 'SELECT * FROM activity_feed()')).length, 0)
  }
  await locked()
  await refused('authenticated', u, 'UPDATE profiles SET must_set_password = false')

  await t.db.exec(`UPDATE auth.users SET email_confirmed_at = now() WHERE id = '${u}'`)
  assert.ok((await p()).email_verified_at)
  await locked()                                            // verified is not enough

  await t.db.exec(`UPDATE auth.users SET encrypted_password = 'hash1' WHERE id = '${u}'`)
  assert.equal((await p()).must_set_password, false)
  assert.equal((await rows(u, 'SELECT * FROM devices')).length, 1)

  const n = await t.q(`SELECT n.user_id, n.entity_type, n.entity_id, a.event_type FROM notifications n JOIN audit_log a ON a.id = n.audit_id WHERE n.event_type = 'account.setup_completed'`)
  assert.deepEqual(n, [{ user_id: admin, entity_type: 'user', entity_id: u, event_type: 'account.setup_completed' }], 'the other admin, once')
  await t.db.exec(`DELETE FROM auth.users WHERE id = '${u}'`)
  assert.equal((await t.q(`SELECT 1 FROM audit_log WHERE user_name = 'Ivy'`)).length, 2, 'history outlives the account')
})

test('accepting an invitation is not choosing a password', async () => {
  // What Supabase does when the link is opened: it writes a password, then marks the email verified
  for (const together of [false, true]) {
    const u = await t.invite(`link${together}@x.y`)
    const p = async () => (await t.q('SELECT must_set_password, email_verified_at FROM profiles WHERE id = $1', [u]))[0]
    if (together) await t.db.exec(`UPDATE auth.users SET encrypted_password = 'by-supabase', email_confirmed_at = now() WHERE id = '${u}'`)
    else {
      await t.db.exec(`UPDATE auth.users SET encrypted_password = 'by-supabase' WHERE id = '${u}'`)
      await t.db.exec(`UPDATE auth.users SET email_confirmed_at = now() WHERE id = '${u}'`)
    }
    assert.equal((await p()).must_set_password, true, `still has to choose one (together: ${together})`)
    assert.ok((await p()).email_verified_at)
    assert.equal((await rows(u, 'SELECT * FROM devices')).length, 0, 'no access yet')
    await t.db.exec(`UPDATE auth.users SET encrypted_password = 'chosen' WHERE id = '${u}'`)
    assert.equal((await p()).must_set_password, false)
    assert.equal((await t.q(`SELECT 1 FROM audit_log WHERE event_type = 'account.setup_completed' AND actor_id = $1`, [u])).length, 1)
  }
})

test('the clean-up finds only invited accounts that never chose a password', async () => {
  const fixSql = t.sql('migration_invite_fix.sql')
  const bug = await t.invite('bug@x.y')
  // the old rule: Supabase's own password write already counted
  await t.db.exec(`UPDATE auth.users SET invited_at = now(), email_confirmed_at = now() WHERE id = '${bug}'; UPDATE profiles SET must_set_password = false, password_changed_at = now() WHERE id = '${bug}'`)
  const done = await t.invite('done@x.y')
  await t.db.exec(`UPDATE auth.users SET invited_at = now(), email_confirmed_at = now() WHERE id = '${done}'; UPDATE auth.users SET encrypted_password = 'chosen' WHERE id = '${done}'`)
  await t.db.exec(fixSql); await t.db.exec(fixSql)
  const m = async id => (await t.q('SELECT must_set_password m FROM profiles WHERE id = $1', [id]))[0].m
  assert.deepEqual([await m(bug), await m(done), await m(admin), await m(staff)], [true, false, false, false])
})

test('a password change tells its owner and stores nothing secret', async () => {
  await t.db.exec(`UPDATE auth.users SET encrypted_password = 'hash-secret' WHERE id = '${staff}'`)
  const n = await t.q(`SELECT user_id FROM notifications WHERE event_type = 'security.password_changed'`)
  assert.deepEqual(n, [{ user_id: staff }])
  for (const table of ['audit_log', 'notifications']) assert.ok(!JSON.stringify(await t.q(`SELECT * FROM ${table}`)).includes('hash'), table)
})

// ── Notifications: privacy ───────────────────────────────────
test('notifications are private', async () => {
  assert.equal((await rows(admin, `SELECT * FROM notifications WHERE user_id = '${staff}'`)).length, 0)
  assert.ok((await t.as('anon', null, 'SELECT * FROM notifications')).err)
  await refused('authenticated', staff, `INSERT INTO notifications (user_id, title) VALUES ('${admin}', 'x')`)
  await refused('authenticated', staff, `UPDATE notifications SET title = 'x'`)
  await refused('authenticated', staff, `UPDATE notifications SET read_at = now() WHERE user_id = '${admin}'`)
  await refused('authenticated', staff, 'DELETE FROM notifications')
  assert.ok((await t.as('authenticated', staff, `UPDATE notifications SET user_id = '${admin}'`)).err)
  assert.equal((await t.as('authenticated', staff, 'UPDATE notifications SET read_at = now()')).affectedRows, 1)
})

test('realtime publishes every table the bell listens to', async () => {
  const pub = (await t.q(`SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime'`)).map(r => r.tablename)
  for (const x of ['alerts', 'notifications', 'audit_log', 'notification_reads', 'notification_cursor']) {
    assert.ok(pub.includes(x), x)
    assert.equal((await t.q(`SELECT relrowsecurity r FROM pg_class WHERE oid = '${x}'::regclass`))[0].r, true, `${x} has RLS, so realtime is filtered too`)
  }
})

// ── Events ───────────────────────────────────────────────────
const record = s => t.as('service_role', null, `SELECT record_event(${s}) id`)

test('record_event: entry + notification together, once per key', async () => {
  const call = `'account.role_changed', 'staff@x.y', '${admin}', 'Ana', p_target => '${staff}', p_body => 'b', p_key => 'k1'`
  const a = await record(call), b = await record(call)
  assert.ok(a.rows[0].id)
  assert.equal(a.rows[0].id, b.rows[0].id, 'a retry returns the same entry')
  assert.equal((await t.q(`SELECT 1 FROM audit_log WHERE event_key = 'k1'`)).length, 1)
  const n = await t.q(`SELECT user_id, event_type, severity FROM notifications WHERE audit_id = $1`, [a.rows[0].id])
  assert.deepEqual(n, [{ user_id: staff, event_type: 'account.role_changed', severity: 'warn' }], 'only the person it is about')
  const none = await record(`'account.updated', 'staff@x.y', '${admin}', 'Ana', p_target => '${staff}'`)
  assert.equal((await t.q('SELECT 1 FROM notifications WHERE audit_id = $1', [none.rows[0].id])).length, 0)
})

test('record_event: server only, known types only, no secrets', async () => {
  for (const role of ['anon', 'authenticated']) assert.ok((await t.as(role, admin, `SELECT record_event('other', 'x')`)).err)
  assert.match((await record(`'made.up', 'x'`)).err, /Unknown event type/)
  for (const bad of ['{"password":"x"}', '{"a":{"reset_token":"x"}}', '{"snmp_community":"x"}', '{"apiKey":"x"}', '[]']) {
    assert.ok((await record(`'other', 'x', p_metadata => '${bad}'`)).err, bad)
  }
  assert.ok((await record(`'other', 'x', p_metadata => '{"count":3}'`)).rows)
})

test('the activity log is append-only, for everyone', async () => {
  for (const s of [`UPDATE audit_log SET object_name = 'x'`, 'DELETE FROM audit_log', 'TRUNCATE audit_log CASCADE']) {
    assert.match((await t.as('service_role', null, s)).err ?? '', /append-only/, s)
    assert.match(await t.attempt(s) ?? '', /append-only/, `owner: ${s}`)
    assert.ok((await t.as('authenticated', admin, s)).err)
  }
  await refused('authenticated', admin, `INSERT INTO audit_log (user_name, user_ip, action, object_name) VALUES ('a', 'b', 'c', 'd')`)
})

test('old entries and direct inserts get an event type', async () => {
  const m = Object.fromEntries((await t.q(`SELECT action, event_type FROM audit_log WHERE user_name = 'Admin'`)).map(r => [r.action, r.event_type]))
  assert.deepEqual(m, { 'User Added': 'account.invited', 'Something old': 'other' })
  const d = await t.q(`INSERT INTO audit_log (user_name, user_ip, action, object_name) VALUES ('S', '-', 'Building Renamed', 'x') RETURNING event_type`)
  assert.equal(d[0].event_type, 'settings.building_renamed')
})

test('every alert title the agent writes maps to its event', async () => {
  const cases = {
    'R1 is offline': 'device.offline', 'R1 is back online': 'device.online', 'R1 is unreachable': 'device.unreachable',
    'R1 is reachable again': 'device.reachable', 'PC connected (new device)': 'device.discovered', 'R1 high latency': 'device.latency',
    'R1 very high latency': 'device.latency', 'R1 is flapping': 'device.flapping', 'R1 cpu at 96%': 'device.resource', 'R1 memory at 90%': 'device.resource',
    'R1 is not responding to SNMP': 'snmp.offline', 'R1 is responding to SNMP again': 'snmp.online',
    'Monitoring agent is offline': 'agent.offline', 'Anything else': 'alert.raised',
  }
  for (const [title, type] of Object.entries(cases)) assert.equal((await t.q('SELECT alert_event_type($1) x', [title]))[0].x, type, title)
})

test('alerts: handled by active staff, logged once, never copied', async () => {
  await t.db.exec(`INSERT INTO alerts (severity, title, device_ip) VALUES ('crit', 'R1 is offline', '10.0.0.1'), ('warn', 'R2 high latency', '10.0.0.2'), ('info', 'R3 is back online', '10.0.0.3')`)
  const n = async () => (await t.q('SELECT count(*)::int c FROM audit_log'))[0].c
  let before = await n()
  await t.db.exec(`UPDATE alerts SET acked = true, resolved_at = now(), resolved_by = 'System' WHERE title = 'R3 is back online'`)
  assert.equal(await n(), before, 'the agent is not a person')
  await t.as('authenticated', staff, `UPDATE alerts SET acked = true, resolved_at = now(), resolution_notes = 'cable' WHERE title = 'R1 is offline'`)
  const [e] = await t.q(`SELECT event_type, actor_id, alert_id IS NOT NULL linked, before_val, after_val FROM audit_log WHERE event_type = 'alert.resolved'`)
  assert.deepEqual(e, { event_type: 'alert.resolved', actor_id: staff, linked: true, before_val: 'Active', after_val: 'Resolved: cable' })
  before = await n()
  await t.as('authenticated', staff, `UPDATE alerts SET acked = true WHERE title = 'R1 is offline'`)
  assert.equal(await n(), before, 'no change, no entry')
  await t.as('authenticated', staff, 'UPDATE alerts SET suppressed = true')
  const [bulk] = await t.q(`SELECT object_name, alert_id FROM audit_log WHERE event_type = 'alert.suppressed'`)
  assert.deepEqual(bulk, { object_name: '3 alerts', alert_id: null }, 'a bulk action is one entry')
  await t.as('authenticated', staff, 'UPDATE alerts SET suppressed = false')
  assert.ok((await t.as('authenticated', staff, `UPDATE alerts SET title = 'x'`)).err)
  await refused('authenticated', staff, 'DELETE FROM alerts')
  assert.ok((await t.as('anon', null, 'SELECT * FROM alerts')).err)
})

test('activity feed and bell show the same network events with the same names', async () => {
  const act = (await rows(admin, `SELECT * FROM activity_feed(p_limit => 100, p_category => 'network')`)).map(r => [r.key, r.event_type, r.label])
  const bell = (await rows(admin, 'SELECT * FROM notification_feed(p_limit => 100)')).filter(r => r.source === 'alert').map(r => [`alert-${r.id}`, r.event_type, r.label])
  assert.equal(act.length, 3)
  assert.deepEqual(act.sort(), bell.sort())
})

test('activity feed: admins only; filter, search, period, paging, one entry', async () => {
  assert.equal((await rows(staff, 'SELECT * FROM activity_feed()')).length, 0)
  assert.equal((await rows(staff, 'SELECT activity_count() c'))[0].c, 0)
  assert.ok((await t.as('anon', null, 'SELECT * FROM activity_feed()')).err)
  assert.equal((await rows(staff, 'SELECT * FROM audit_log')).length, 0)

  const all = await rows(admin, 'SELECT * FROM activity_feed(p_limit => 100)')
  assert.equal((await rows(admin, 'SELECT activity_count() c'))[0].c, all.length)
  assert.equal(new Set(all.map(r => r.key)).size, all.length, 'each event once')
  const paged = [...await rows(admin, 'SELECT key FROM activity_feed(p_limit => 4)'), ...await rows(admin, 'SELECT key FROM activity_feed(p_limit => 4, p_offset => 4)')]
  assert.deepEqual(paged.map(r => r.key), all.slice(0, 8).map(r => r.key))
  for (const args of [`p_category => 'users'`, `p_category => 'network'`, `p_search => 'offline'`, `p_search => '10.0.0.2'`, `p_search => '100%'`, `p_since => now() + interval '1 hour'`]) {
    const list = await rows(admin, `SELECT * FROM activity_feed(p_limit => 100, ${args})`)
    assert.equal((await rows(admin, `SELECT activity_count(${args}) c`))[0].c, list.length, args)
  }
  assert.equal((await rows(admin, `SELECT * FROM activity_feed(p_search => '100%')`)).length, 0, '% is not a wildcard')
  const one = all.find(r => r.event_type === 'account.role_changed')
  const linked = await rows(admin, `SELECT * FROM activity_feed(p_entry => '${one.key}')`)
  assert.deepEqual([linked.length, linked[0].notified], [1, 1])
})

test('the bell lists exactly what the earlier query listed', async () => {
  await t.db.exec(`INSERT INTO alerts (severity, title, created_at) SELECT 'warn', 'X' || i || ' is unreachable', now() - i * interval '1 day' FROM generate_series(1, 12) i`)
  const [first] = await t.q(`SELECT id FROM alerts ORDER BY id DESC LIMIT 1`)
  await t.as('authenticated', admin, `INSERT INTO notification_reads (user_id, alert_id, cleared_at) VALUES ('${admin}', ${first.id}, now())`)
  for (const args of ['', `p_severity => 'warn'`, 'p_unread_only => true', 'p_include_cleared => true', `p_before => now() - interval '3 days'`]) {
    const feed = await rows(admin, `SELECT source, id, is_read, cleared FROM notification_feed(p_limit => 200${args && ', ' + args})`)
    const old = await rows(admin, `SELECT source, id, is_read, cleared FROM notification_feed_rows(${args}) ORDER BY created_at DESC, source, id DESC`)
    assert.deepEqual(feed, old, args)
    assert.equal((await rows(admin, `SELECT notification_feed_count(${args}) c`))[0].c, old.length, args)
    const paged = [...await rows(admin, `SELECT source, id FROM notification_feed(p_limit => 3${args && ', ' + args})`), ...await rows(admin, `SELECT source, id FROM notification_feed(p_limit => 3, p_offset => 3${args && ', ' + args})`)]
    assert.deepEqual(paged, old.slice(0, 6).map(({ source, id }) => ({ source, id })), `pages ${args}`)
  }
})

test('unread count and mark-all agree with the list', async () => {
  const unread = async () => (await rows(admin, 'SELECT notification_unread_count() c'))[0].c
  const list = async () => (await rows(admin, 'SELECT * FROM notification_feed(p_limit => 100, p_unread_only => true)')).length
  assert.ok(await unread() > 0)
  assert.equal(await unread(), await list())
  await t.as('authenticated', admin, `INSERT INTO notification_cursor (user_id, read_before) VALUES ('${admin}', now())`)
  assert.deepEqual([await unread(), await list()], [0, 0])
})

test('mark as unread: own rows only, counted at once, undone by read, clear or mark-all', async () => {
  const unread = async () => (await rows(admin, 'SELECT notification_unread_count() c'))[0].c
  const unreadKeys = async () => (await rows(admin, 'SELECT source, id FROM notification_feed(p_limit => 100, p_unread_only => true)')).map(r => `${r.source}-${r.id}`).sort()
  const same = async () => {
    for (const args of ['', 'p_unread_only => true', 'p_include_cleared => true']) {
      const feed = await rows(admin, `SELECT source, id, is_read, cleared FROM notification_feed(p_limit => 200${args && ', ' + args})`)
      const old = await rows(admin, `SELECT source, id, is_read, cleared FROM notification_feed_rows(${args}) ORDER BY created_at DESC, source, id DESC`)
      assert.deepEqual(feed, old, args)
    }
    assert.equal(await unread(), (await unreadKeys()).length)
  }
  assert.equal(await unread(), 0, 'everything was marked read')
  // an alert older than 7 days (read by the age rule, never opened) and one of the admin's own notifications
  const [old] = await t.q(`SELECT id FROM alerts WHERE created_at < now() - interval '8 days' AND NOT suppressed ORDER BY id LIMIT 1`)
  const [own] = await t.q('SELECT id FROM notifications WHERE user_id = $1 AND cleared_at IS NULL LIMIT 1', [admin])
  assert.ok(old && own)

  assert.equal((await t.as('authenticated', admin, `INSERT INTO notification_reads (user_id, alert_id, marked_unread_at) VALUES ('${admin}', ${old.id}, now())
    ON CONFLICT (user_id, alert_id) DO UPDATE SET marked_unread_at = excluded.marked_unread_at`)).affectedRows, 1)
  assert.equal((await t.as('authenticated', admin, `UPDATE notifications SET marked_unread_at = now() WHERE id = ${own.id}`)).affectedRows, 1)
  assert.deepEqual(await unreadKeys(), [`account-${own.id}`, `alert-${old.id}`].sort())
  assert.equal(await unread(), 2)
  await same()

  // nobody else can change them
  await refused('authenticated', staff, `UPDATE notifications SET marked_unread_at = NULL WHERE id = ${own.id}`)
  await refused('authenticated', staff, `UPDATE notification_reads SET marked_unread_at = NULL WHERE user_id = '${admin}'`)
  assert.ok((await t.as('authenticated', staff, `INSERT INTO notification_reads (user_id, alert_id, marked_unread_at) VALUES ('${admin}', ${old.id}, now())`)).err)
  assert.ok((await t.as('anon', null, `UPDATE notifications SET marked_unread_at = now()`)).err)
  assert.equal(await unread(), 2)

  // marking read again clears it
  await t.as('authenticated', admin, `UPDATE notification_reads SET read_at = now(), marked_unread_at = NULL WHERE user_id = '${admin}' AND alert_id = ${old.id}`)
  await t.as('authenticated', admin, `UPDATE notifications SET read_at = now(), marked_unread_at = NULL WHERE id = ${own.id}`)
  assert.deepEqual([await unread(), (await unreadKeys()).length], [0, 0])

  // a cleared notification is never unread; "Mark all as read" also ends a mark
  await t.as('authenticated', admin, `UPDATE notification_reads SET marked_unread_at = now() WHERE user_id = '${admin}' AND alert_id = ${old.id}`)
  await t.as('authenticated', admin, `UPDATE notifications SET marked_unread_at = now(), cleared_at = now() WHERE id = ${own.id}`)
  assert.deepEqual(await unreadKeys(), [`alert-${old.id}`])
  await same()
  await t.as('authenticated', admin, `UPDATE notification_cursor SET read_before = now() WHERE user_id = '${admin}'`)
  assert.deepEqual([await unread(), (await unreadKeys()).length], [0, 0])
  await t.as('authenticated', admin, `UPDATE notifications SET cleared_at = NULL, marked_unread_at = NULL WHERE id = ${own.id}`)
})

// ── Remaining tables ─────────────────────────────────────────
test('locked tables', async () => {
  const wait = await t.invite('wait@x.y', 'net_admin')
  for (const x of ['config_backups', 'status_events', 'report_snapshots', 'scan_results', 'traffic_samples', 'lifecycle', 'maintenance_windows', 'clients', 'sla_data']) {
    assert.ok((await t.as('anon', null, `SELECT * FROM ${x}`)).err, x)
    assert.equal((await rows(wait, `SELECT * FROM ${x}`)).length, 0, x)
    assert.equal((await rows(staff, `SELECT * FROM ${x}`)).length, x === 'config_backups' ? 0 : 1, x)
    assert.equal((await rows(admin, `SELECT * FROM ${x}`)).length, 1, x)
    assert.ok(!(await t.as('service_role', null, `DELETE FROM ${x} WHERE false`)).err, x)
  }
  await refused('authenticated', staff, `DELETE FROM maintenance_windows`)
  assert.equal((await t.as('authenticated', admin, `UPDATE maintenance_windows SET note = 'n'`)).affectedRows, 1)
})

test('sign-ins and sign-outs are logged with time, address and browser', async () => {
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
  const [s1] = await t.q(`INSERT INTO auth.sessions (user_id, user_agent, ip) VALUES ($1, $2, '203.0.113.7') RETURNING id`, [staff, ua])
  await t.q(`INSERT INTO auth.sessions (user_id, user_agent) VALUES ($1, $2)`, [staff, 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1'])
  await t.q('DELETE FROM auth.sessions WHERE id = $1', [s1.id])
  const log = await t.q(`SELECT event_type, user_ip, after_val, actor_id FROM audit_log WHERE event_type LIKE 'session.%' ORDER BY logged_at, event_type`)
  assert.deepEqual(log.map(r => [r.event_type, r.user_ip, r.after_val, r.actor_id === staff]), [
    ['session.signed_in', '203.0.113.7', 'Chrome on Windows', true],
    ['session.signed_in', '—', 'Safari on iPhone/iPad', true],
    ['session.signed_out', '203.0.113.7', 'Chrome on Windows', true],
  ])
  assert.equal((await t.q(`SELECT 1 FROM notifications WHERE event_type LIKE 'session.%'`)).length, 0, 'nobody is notified')
  // only admins see them, in their own tab
  const tab = await rows(admin, `SELECT label FROM activity_feed(p_category => 'sessions', p_limit => 50)`)
  assert.deepEqual(tab.map(r => r.label).sort(), ['Signed In', 'Signed In', 'Signed Out'])
  assert.equal((await rows(staff, `SELECT * FROM activity_feed(p_category => 'sessions')`)).length, 0)
  // a removed account's sessions are not "sign-outs"; a broken row never blocks signing in
  const gone = await t.invite('gone@x.y')
  await t.q(`INSERT INTO auth.sessions (user_id) VALUES ($1)`, [gone])
  await t.db.exec(`DELETE FROM auth.users WHERE id = '${gone}'`)
  assert.equal((await t.q(`SELECT 1 FROM audit_log WHERE event_type = 'session.signed_out' AND object_name = 'gone@x.y'`)).length, 0)
  assert.equal((await t.q(`SELECT browser_summary(NULL) a, browser_summary('Mozilla/5.0 (Macintosh; Intel Mac OS X) Edg/120') b`))[0].b, 'Edge on Mac')
})

test('the email of an account follows Supabase Auth', async () => {
  await t.db.exec(`UPDATE auth.users SET email = 'renamed@x.y' WHERE id = '${staff}'`)
  assert.equal((await t.q('SELECT email FROM profiles WHERE id = $1', [staff]))[0].email, 'renamed@x.y')
})
