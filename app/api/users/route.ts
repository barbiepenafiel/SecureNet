import { createServerClient } from '@/lib/supabase'
import { requirePermission } from '@/lib/auth-server'
import { logActivity, notifyUser } from '@/lib/activity-server'
import { confirmUrl } from '@/lib/auth-links'
import { inviteError } from '@/lib/auth-errors'
import { ROLE_LABEL, type Profile, type Role } from '@/lib/roles'

export const runtime = 'nodejs'

const ROLES: Role[] = ['net_admin', 'it_staff']
const RUN_MIGRATION = 'Run supabase/migration_accounts.sql in the Supabase SQL Editor first.'

// List all users
export async function GET() {
  const gate = await requirePermission('users.manage')
  if (gate instanceof Response) return gate

  const { data, error } = await createServerClient()
    .from('profiles').select('*').order('created_at')
  if (error) return Response.json({ error: error.message }, { status: 500 })
  return Response.json({ users: data })
}

// Invite a user. Supabase emails them a one-time link that verifies their
// address; they then choose their own password. No usable password is ever
// made, shown or stored here.
export async function POST(req: Request) {
  const gate = await requirePermission('users.manage')
  if (gate instanceof Response) return gate

  const body = await req.json().catch(() => ({}))
  const email = String(body.email ?? '').trim().toLowerCase()
  const full_name = String(body.full_name ?? '').trim().slice(0, 80)
  const role = body.role as Role
  const building_access = String(body.building_access ?? 'All sites')

  if (!email || !full_name) return Response.json({ error: 'Name and email are required' }, { status: 400 })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Response.json({ error: 'Enter a valid email address' }, { status: 400 })
  if (!ROLES.includes(role)) return Response.json({ error: 'Invalid role' }, { status: 400 })

  const db = createServerClient()
  const { data: existing, error: findErr } = await db.from('profiles').select('id').eq('email', email).limit(1)
  if (findErr) return Response.json({ error: findErr.message }, { status: 500 })
  if (existing?.length) return Response.json({ error: 'An account with this email already exists' }, { status: 409 })

  // The database creates an account only if this row exists (handle_new_user)
  const { error: invErr } = await db.from('account_invites')
    .upsert({ email, full_name, role, building_access, created_at: new Date().toISOString() })
  if (invErr) {
    const missing = /account_invites|schema cache/i.test(invErr.message)
    return Response.json({ error: missing ? RUN_MIGRATION : 'Could not save the invitation. Try again.' }, { status: missing ? 501 : 500 })
  }

  const { error } = await db.auth.admin.inviteUserByEmail(email, { redirectTo: confirmUrl(req, 'invite') })
  if (error) {
    await db.from('account_invites').delete().eq('email', email)     // don't leave it open
    return Response.json({ error: inviteError(error) }, { status: error.status === 429 ? 429 : 400 })
  }

  await logActivity({ req, actor: gate, action: 'User Invited', object: email, after: `${ROLE_LABEL[role]} · ${building_access}` })
  return Response.json({ ok: true, email })
}

// Change a user's role, name or building access
export async function PATCH(req: Request) {
  const gate = await requirePermission('users.manage')
  if (gate instanceof Response) return gate

  const body = await req.json().catch(() => ({}))
  const id = String(body.id ?? '')
  if (!id) return Response.json({ error: 'Missing user id' }, { status: 400 })

  const db = createServerClient()
  const { data: found } = await db.from('profiles').select('*').eq('id', id).maybeSingle()
  const cur = found as Profile | null
  if (!cur) return Response.json({ error: 'User not found' }, { status: 404 })

  const patch: Record<string, string> = {}
  if (body.role !== undefined) {
    if (!ROLES.includes(body.role)) return Response.json({ error: 'Invalid role' }, { status: 400 })
    if (id === gate.id && body.role !== 'net_admin') {
      return Response.json({ error: "You can't remove your own admin role" }, { status: 400 })
    }
    patch.role = body.role
  }
  if (body.full_name !== undefined) patch.full_name = String(body.full_name).trim()
  if (body.building_access !== undefined) patch.building_access = String(body.building_access)

  const old = (k: string) => String(cur[k as keyof Profile] ?? '')
  const changed = Object.keys(patch).filter(k => patch[k] !== old(k))
  if (!changed.length) return Response.json({ ok: true })

  const { error } = await db.from('profiles').update(patch).eq('id', id)
  if (error) return Response.json({ error: error.message }, { status: 500 })

  const show = (k: string, v: string) => k === 'role' ? ROLE_LABEL[v as Role] ?? v : v
  const auditId = await logActivity({
    req, actor: gate, action: 'User Updated', object: cur.email,
    before: changed.map(k => show(k, old(k))).join(' · '),
    after: changed.map(k => show(k, patch[k])).join(' · '),
  })
  if (changed.includes('role') && id !== gate.id) {
    await notifyUser(id, {
      title: 'Your role was changed',
      body: `${gate.full_name || gate.email} changed your role from ${ROLE_LABEL[cur.role]} to ${ROLE_LABEL[patch.role as Role]}.`,
      auditId,
    })
  }
  return Response.json({ ok: true })
}

// Remove a user's account
export async function DELETE(req: Request) {
  const gate = await requirePermission('users.manage')
  if (gate instanceof Response) return gate

  const id = new URL(req.url).searchParams.get('id') ?? ''
  if (!id) return Response.json({ error: 'Missing user id' }, { status: 400 })
  if (id === gate.id) return Response.json({ error: "You can't delete your own account" }, { status: 400 })

  const db = createServerClient()
  const { data: p } = await db.from('profiles').select('email').eq('id', id).single()
  const { error } = await db.auth.admin.deleteUser(id)
  if (error) return Response.json({ error: error.message }, { status: 500 })
  await logActivity({ req, actor: gate, action: 'User Removed', object: p?.email ?? id })
  return Response.json({ ok: true })
}
