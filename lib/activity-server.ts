// Server-only: record something a person did. The database writes the activity
// entry and its notifications together (record_event in migration_events.sql),
// so the two can't differ. Never pass passwords, tokens or email links.
import { createServerClient } from '@/lib/supabase'
import { EVENTS, type EventType } from '@/lib/events'

interface EventInput {
  req: Request
  actor: { id: string; full_name: string; email: string }
  type: EventType
  object: string
  before?: string
  after?: string
  key?: string                       // same key = same event: a retry is recorded once
  target?: string                    // the user it is about
  title?: string                     // notification text, when it differs from the event's label
  body?: string
  link?: string
  metadata?: Record<string, string | number | boolean>
}

// A key that makes a double click or a retried request count once per minute
export const minuteKey = (...parts: string[]) => [...parts, Math.floor(Date.now() / 60_000)].join(':')

export async function recordEvent(e: EventInput): Promise<void> {
  const db = createServerClient()
  const actorName = e.actor.full_name || e.actor.email
  const ip = e.req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'server'
  const { error } = await db.rpc('record_event', {
    p_type: e.type, p_object: e.object, p_actor: e.actor.id, p_actor_name: actorName, p_ip: ip,
    p_before: e.before ?? null, p_after: e.after ?? null, p_key: e.key ?? null, p_target: e.target ?? null,
    p_title: e.title ?? null, p_body: e.body ?? null, p_link: e.link ?? null, p_metadata: e.metadata ?? {},
  })
  if (!error) return

  if (error.code === 'PGRST202') {   // before migration_events.sql: keep the activity entry
    const { error: old } = await db.from('audit_log').insert({
      user_name: actorName, user_ip: ip, actor_id: e.actor.id, action: EVENTS[e.type].label, object_name: e.object,
      before_val: e.before ?? '—', after_val: e.after ?? '—',
    })
    if (old) console.error('[activity] could not save:', e.type, old.message)
    return
  }
  console.error('[activity] could not save:', e.type, error.message)
}
