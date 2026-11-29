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
  for (const f of ['migration_accounts.sql', 'migration_lockdown.sql', 'migration_events.sql']) await t.migrate(f)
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
