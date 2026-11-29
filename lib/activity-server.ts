// Server-only: write the activity log (audit_log) and tell people about it.
// Never pass passwords, tokens or email links to these functions.
import { createServerClient } from '@/lib/supabase'
import type { AlertSeverity } from '@/lib/database.types'

interface ActivityInput {
  req: Request
  actor: { id: string; full_name: string; email: string }
  action: string
  object: string
  before?: string
  after?: string
}

// Returns the entry's id, so a notification can point to it
export async function logActivity({ req, actor, action, object, before = '—', after = '—' }: ActivityInput): Promise<string | null> {
  const db = createServerClient()
  const row = {
    user_name: actor.full_name || actor.email,
    user_ip: req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'server',
    action, object_name: object, before_val: before, after_val: after,
  }
  let { data, error } = await db.from('audit_log').insert({ ...row, actor_id: actor.id }).select('id').single()
  if (error && /actor_id|schema cache/i.test(error.message)) {   // before migration_accounts.sql
    ({ data, error } = await db.from('audit_log').insert(row).select('id').single())
  }
  if (error) console.error('[activity] could not save:', action, error.message)
  return data?.id ?? null
}

// One notification for one user, linked to the activity that caused it
export async function notifyUser(userId: string, n: {
  severity?: AlertSeverity; title: string; body?: string; link?: string; auditId?: string | null
}) {
  const { error } = await createServerClient().from('notifications').insert({
    user_id: userId, severity: n.severity ?? 'info', title: n.title,
    body: n.body ?? null, link: n.link ?? null, audit_id: n.auditId ?? null,
  })
  if (error) console.error('[notify] could not save:', n.title, error.message)
}
