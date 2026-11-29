import { createServerClient } from '@/lib/supabase'
import { requirePermission } from '@/lib/auth-server'
import { minuteKey, recordEvent } from '@/lib/activity-server'
import { confirmUrl } from '@/lib/auth-links'
import { inviteError } from '@/lib/auth-errors'
import { accountState, type Profile } from '@/lib/roles'

export const runtime = 'nodejs'

// POST { id } — email the next setup link to a user who isn't set up yet
export async function POST(req: Request) {
  const gate = await requirePermission('users.manage')
  if (gate instanceof Response) return gate
  const id = String((await req.json().catch(() => ({}))).id ?? '')
  const db = createServerClient()
  const { data } = await db.from('profiles').select('*').eq('id', id).maybeSingle()
  const p = data as Profile | null
  if (!p) return Response.json({ error: 'User not found' }, { status: 404 })

  const state = accountState(p)
  let error
  if (state === 'unverified') {
    ({ error } = await db.auth.admin.inviteUserByEmail(p.email, { redirectTo: confirmUrl(req, 'invite') }))
  } else if (state === 'set_password') {
    // Email verified, but the page was closed before choosing a password
    ({ error } = await db.auth.resetPasswordForEmail(p.email, { redirectTo: confirmUrl(req, 'recovery') }))
  } else {
    return Response.json({ error: 'This account does not need a setup email' }, { status: 409 })
  }
  if (error) return Response.json({ error: inviteError(error) }, { status: error.status === 429 ? 429 : 400 })

  await recordEvent({ req, actor: gate, type: 'account.invite_resent', object: p.email, target: id, key: minuteKey('account.invite_resent', id) })
  return Response.json({ ok: true, email: p.email })
}
