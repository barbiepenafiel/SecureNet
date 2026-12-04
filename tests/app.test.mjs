// Page access, live notifications, event catalog, email-link sessions
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { decide } from '../lib/route-guard.ts'
import { accountState } from '../lib/roles.ts'
import { dedupe, mergeLive, rowFromNotification, subscribeNotifications } from '../lib/notification-live.ts'
import { EVENTS } from '../lib/events.ts'
import { fromEmailLink } from '../lib/session-kind.ts'
import { authError, inviteError } from '../lib/auth-errors.ts'
import { gated } from '../lib/gated.ts'
import { SessionCache, TIMED_OUT, isUnavailable, within } from '../lib/session-cache.ts'
import { createDb } from './helpers/db.mjs'

// ── Account states → pages ───────────────────────────────────
const profile = o => ({ email_verified_at: 'x', must_set_password: false, ...o })

test('account states', () => {
  assert.equal(accountState(profile()), 'active')
  assert.equal(accountState(profile({ email_verified_at: null, must_set_password: true })), 'unverified')
  assert.equal(accountState(profile({ must_set_password: true })), 'set_password')
})

test('who may open what', () => {
  const go = (p, state, role = 'it_staff') => { const d = decide(p, state, role); return d.do === 'redirect' ? d.to + (d.search ?? '') : d.do === 'deny' ? d.status : 'ok' }
  // signed out
  assert.equal(go('/devices', null), '/login?next=%2Fdevices')
  assert.equal(go('/', null), '/about', 'visitors see the landing page')
  for (const st of [null, 'set_password', 'unverified', 'active']) assert.equal(go('/about', st), 'ok', `landing page: ${st}`)
  assert.equal(go('/api/users', null), 401)
  for (const p of ['/login', '/forgot-password', '/set-password', '/auth/confirm/invite']) assert.equal(go(p, null), 'ok', p)
  assert.equal(go('/auth/other', null), '/login?next=%2Fauth%2Fother')
  // not set up: nothing but its own page
  for (const p of ['/', '/devices', '/settings', '/no-access', '/login']) assert.equal(go(p, 'set_password', 'net_admin'), '/set-password', p)
  assert.equal(go('/api/users', 'set_password', 'net_admin'), 403)
  assert.equal(go('/devices', 'unverified'), '/no-access')
  assert.equal(go('/no-access', 'unverified'), 'ok')
  // active
  assert.equal(go('/devices', 'active'), 'ok')
  assert.equal(go('/login', 'active'), '/')
  for (const p of ['/settings', '/auditlog', '/config/x']) {
    assert.equal(go(p, 'active', 'it_staff'), '/?denied=1', p)
    assert.equal(go(p, 'active', 'net_admin'), 'ok', p)
  }
})

// ── Live notifications ───────────────────────────────────────
const row = (id, o = {}) => ({ key: `account-${id}`, source: 'account', item: { id, created_at: `2026-01-0${id}T00:00:00Z` }, read: false, cleared: false, ...o })

test('merging: newest first, no duplicates, limited', () => {
  let list = []
  for (const r of [row(1), row(3), row(2), row(3)]) list = mergeLive(list, r, { limit: 10 })
  assert.deepEqual(list.map(r => r.item.id), [3, 2, 1])
  list = mergeLive(list, row(2, { read: true }), { limit: 10 })
  assert.deepEqual(list.map(r => r.read), [false, true, false], 'an update replaces the row')
  assert.deepEqual(mergeLive(list, row(4), { limit: 2 }).map(r => r.item.id), [4, 3])
  assert.deepEqual(mergeLive(list, row(3, { cleared: true }), { limit: 10 }).map(r => r.item.id), [2, 1])
  assert.deepEqual(mergeLive(list, row(1, { read: true }), { limit: 10, unreadOnly: true }).map(r => r.item.id), [3, 2])
  // an alert and a notification with the same number are different things
  assert.equal(mergeLive(list, row(3, { key: 'alert-3', source: 'alert' }), { limit: 10 }).length, 4)
  assert.deepEqual(dedupe([row(1), row(1), row(2)]).map(r => r.item.id), [1, 2])
})

test('a notifications row becomes a list row', () => {
  assert.deepEqual([rowFromNotification({ id: 5, read_at: null, cleared_at: null }).key, rowFromNotification({ id: 5, read_at: 'x' }).read, rowFromNotification({ id: 5, cleared_at: 'x' }).cleared], ['account-5', true, true])
  // marked as unread: unread until read (marked_unread_at back to NULL) or cleared
  assert.equal(rowFromNotification({ id: 5, read_at: 'x', marked_unread_at: 'y' }).read, false)
  assert.equal(rowFromNotification({ id: 5, read_at: 'x', marked_unread_at: null }).read, true)
  assert.equal(rowFromNotification({ id: 5, read_at: 'x', cleared_at: 'x', marked_unread_at: 'y' }).read, true)
})

function fakeClient() {
  const c = { removed: [], channels: [], channel(name) {
    const ch = { name, handlers: [], on(_t, f, cb) { ch.handlers.push([f, cb]); return ch }, subscribe(cb) { ch.status = cb; return ch } }
    c.channels.push(ch); return ch
  }, removeChannel(ch) { c.removed.push(ch) } }
  return c
}

test('subscription: only this user, cleaned up once, silent afterwards', () => {
  const c = fakeClient(), seen = []
  const stop = subscribeNotifications(c, 'u1', 'bell', {
    onRow: (r, isNew) => seen.push([r.key, isNew]), onAlert: n => seen.push(['alert', n]), onState: () => seen.push('state'), onStatus: ok => seen.push(ok) })
  const [ch] = c.channels
  for (const [f] of ch.handlers) if (f.table !== 'alerts') assert.equal(f.filter, 'user_id=eq.u1', f.table)
  const fire = (table, event, payload) => ch.handlers.filter(([f]) => f.table === table && (f.event === event || f.event === '*')).forEach(([, cb]) => cb(payload))
  fire('notifications', 'INSERT', { eventType: 'INSERT', new: { id: 1 } })
  fire('notifications', 'UPDATE', { eventType: 'UPDATE', new: { id: 1, read_at: 'x' } })
  fire('alerts', 'INSERT', { eventType: 'INSERT', new: { suppressed: true } })
  fire('notification_reads', '*', { eventType: 'INSERT', new: {} })
  ch.status('SUBSCRIBED'); ch.status('CHANNEL_ERROR'); ch.status('TIMED_OUT'); ch.status('CLOSED')
  assert.deepEqual(seen, [['account-1', true], ['account-1', false], ['alert', false], 'state', true, false, false])
  stop(); stop()
  assert.deepEqual(c.removed, [ch])
  seen.length = 0
  fire('notifications', 'INSERT', { eventType: 'INSERT', new: { id: 2 } }); ch.status('SUBSCRIBED')
  assert.deepEqual(seen, [], 'nothing after sign-out')
})

// ── Event catalog ────────────────────────────────────────────
test('the app and the database have the same events', async () => {
  const t = await createDb()
  for (const f of ['migration_accounts.sql', 'migration_lockdown.sql', 'migration_events.sql', 'migration_signins.sql']) await t.migrate(f)
  const db = Object.fromEntries((await t.q('SELECT * FROM event_types')).map(({ key, ...r }) => [key, r]))
  assert.deepEqual(db, JSON.parse(JSON.stringify(EVENTS)))
})

const files = (dir, out = []) => {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name)
    if (f.isDirectory()) files(p, out); else if (/\.tsx?$/.test(f.name)) out.push(p)
  }
  return out
}
const source = ['app', 'components', 'lib'].flatMap(d => files(d)).map(p => [p.replaceAll('\\', '/'), fs.readFileSync(p, 'utf8')])

test('events are written through one path only', () => {
  for (const [p, s] of source) {
    if (p === 'lib/activity-server.ts') continue
    assert.ok(!/from\('audit_log'\)\s*\.insert/.test(s), `${p} writes audit_log directly`)
    assert.ok(!/from\('notifications'\)\s*\.insert/.test(s), `${p} writes notifications directly`)
  }
})

test('browser code never uses the service key, and nothing logs passwords or tokens', () => {
  for (const [p, s] of source) {
    if (/^['"]use client['"]/.test(s)) {
      assert.ok(!/SERVICE_ROLE|auth\.admin|activity-server|auth-server|createServerClient/.test(s), p)
    }
    for (const [line] of s.matchAll(/console\.\w+\([^\n]*/g)) assert.ok(!/password|token_hash|access_token|refresh_token/i.test(line), `${p}: ${line}`)
  }
})

// ── Email links ──────────────────────────────────────────────
const token = amr => `h.${Buffer.from(JSON.stringify({ amr })).toString('base64url')}.s`

test('only a session from an email link may reset a password', () => {
  for (const m of ['otp', 'recovery', 'invite', 'magiclink']) assert.equal(fromEmailLink(token([{ method: m, timestamp: 1 }])), true, m)
  assert.equal(fromEmailLink(token(['otp'])), true)
  assert.equal(fromEmailLink(token([{ method: 'password', timestamp: 1 }])), false)
  for (const bad of ['', 'x', 'a.b.c', token(undefined), token([])]) assert.equal(fromEmailLink(bad), false, bad)
})

test('errors are explained without raw messages', () => {
  assert.equal(authError({ code: 'invalid_credentials', message: 'raw' }), 'Wrong email or password.')
  assert.match(authError({ status: 429 }), /Too many requests/)
  assert.match(authError({ code: 'same_password' }), /different/)
  assert.ok(!authError({ message: 'pq: secret detail' }).includes('secret'))
  assert.match(inviteError({ status: 500, message: 'Error sending invite email' }), /SMTP/)
})

test('email templates open the app’s own pages and carry only the one-time hash', () => {
  for (const [f, flow] of [['invite', 'invite'], ['reset-password', 'recovery']]) {
    const s = fs.readFileSync(`supabase/email-templates/${f}.html`, 'utf8')
    assert.ok(s.includes(`{{ .SiteURL }}/auth/confirm/${flow}?token_hash={{ .TokenHash }}`), f)
    assert.ok(!/\{\{ \.(Token|Password|Data)[ .}]/.test(s), f)
  }
})

// ── Load on the database ─────────────────────────────────────
const tick = () => new Promise(r => setImmediate(r))

test('a burst of changes causes few reloads, never two at once, and the last one counts', async ctx => {
  ctx.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let runs = 0, now = 0, most = 0, finish
  const go = gated(() => { runs++; now++; most = Math.max(most, now); return new Promise(r => { finish = () => { now--; r() } }) }, 5000)
  go(); go(); go()
  assert.equal(runs, 1, 'the first runs at once')
  for (let i = 0; i < 50; i++) { go(); ctx.mock.timers.tick(1000) }
  assert.equal(runs, 1, 'a slow reload is not joined by others')
  finish(); await tick()
  ctx.mock.timers.tick(4999); assert.equal(runs, 1)
  ctx.mock.timers.tick(1); assert.equal(runs, 2, 'the changes meanwhile cause one more')
  finish(); await tick()
  ctx.mock.timers.tick(60000); assert.equal(runs, 2, 'nothing changed, nothing runs')
  // changes that never stop still get through
  for (let s = 0; s < 60; s++) { go(); ctx.mock.timers.tick(1000); finish?.(); await tick() }
  assert.ok(runs >= 10 && runs <= 15, `about one per 5 s (${runs})`)
  assert.equal(most, 1)
  const before = runs
  go(); go.cancel(); go(); ctx.mock.timers.tick(60000); await tick()
  assert.ok(runs <= before + 1, 'stops after cancel')
})

test('a failed reload does not block the next one; hidden tabs do not reload', async ctx => {
  ctx.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let runs = 0, visible = true
  const go = gated(() => { runs++; throw new Error('x') }, 1000, () => visible)
  go(); await tick(); ctx.mock.timers.tick(1000)
  go(); await tick(); assert.equal(runs, 2)
  visible = false; ctx.mock.timers.tick(5000); go(); await tick(); assert.equal(runs, 2)
  visible = true; go(); await tick(); assert.equal(runs, 3)
})

test('account checks are reused for 10 s, only for the same verified token', () => {
  const c = new SessionCache(), t0 = 1_000_000_000_000, far = t0 / 1000 + 3600
  c.set('tok', 'net_admin', far, t0)
  assert.equal(c.get('tok', t0 + 9_999), 'net_admin')
  assert.equal(c.get('tok', t0 + 10_000), null)
  assert.equal(c.get('tok2', t0), null)
  c.set('old', 'it_staff', t0 / 1000 + 3, t0)
  assert.equal(c.get('old', t0 + 3_000), null, 'never longer than the token itself')
  c.set('none', 'it_staff', undefined, t0)
  assert.equal(c.get('none', t0), null)
  for (let i = 0; i < 600; i++) c.set('x' + i, 'it_staff', far, t0)
  assert.equal(c.get('x0', t0), null, 'bounded')
})

test('a database that does not answer is not "signed out"', async () => {
  for (const e of [{ name: 'AuthRetryableFetchError', status: 0 }, { name: 'TimeoutError' }, { status: 503 }, { status: 429 }]) assert.equal(isUnavailable(e), true)
  for (const e of [null, undefined, { name: 'AuthSessionMissingError', status: 400 }, { name: 'AuthApiError', status: 403 }]) assert.equal(isUnavailable(e), false)
  assert.equal(await within(1000, Promise.resolve(5)), 5)
  assert.equal(await within(10, new Promise(() => {})), TIMED_OUT)
})

test('pages do not reload directly on every row change', () => {
  for (const [p, s] of source) {
    // Small settings tables that rarely change may reload directly
    for (const m of s.matchAll(/table: '(devices|alerts|status_events|traffic_samples|agent_status)' \}, (load\w*|fetchCount)\)/g)) assert.fail(`${p}: ${m[0]}`)
    for (const m of s.matchAll(/setInterval\([^\n]*(load|fetch|refresh)[^\n]*, ([1-9]|10)_000\)/gi)) assert.fail(`${p}: ${m[0]}`)
  }
})

// ── Agent: alerts belong to a device, not to an address ──────
test('two devices that share an address keep separate alerts', async () => {
  const { metaPattern, announceKey } = (await import('../poller/alert-match.js')).default
  const laptop = { ip: '192.168.1.11', mac: '78:BE:81:AB:D6:A8' }, phone = { ip: '192.168.1.11', mac: '3e:2d:b5:14:49:e0' }, bare = { ip: '192.168.1.11', mac: null }
  const like = (pattern, meta) => meta.toLowerCase().includes(pattern.replaceAll('%', '').toLowerCase())   // ilike '%text%'
  const meta = d => `[Discovered] IP: ${d.ip} · MAC: ${d.mac ?? '—'} · Location: Unassigned · Method: ICMP · Status: Online`
  assert.notEqual(announceKey(laptop), announceKey(phone))
  assert.ok(like(metaPattern(laptop), meta(laptop)) && !like(metaPattern(laptop), meta(phone)))
  assert.ok(like(metaPattern(phone), meta({ ...phone, ip: '10.0.0.9' })), 'followed when its address changes')
  assert.equal(announceKey(laptop), announceKey({ ...laptop, ip: '10.0.0.9' }))
  assert.ok(like(metaPattern(bare), meta(bare)) && !like(metaPattern(bare), meta({ ...bare, ip: '192.168.1.110' })))
  assert.notEqual(announceKey(bare), announceKey({ ...bare, ip: '192.168.1.12' }))
})
