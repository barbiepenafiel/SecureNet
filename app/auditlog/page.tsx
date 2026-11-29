import Link from 'next/link'
import { createServerClient } from '@/lib/supabase'
import { getCurrentProfile } from '@/lib/auth-server'
import { accountState, can } from '@/lib/roles'
import { ACTIVITY_FILTERS, CATEGORY_PREFIXES } from '@/lib/activity'
import LiveRefresh from '@/components/LiveRefresh'
import ActivityFilters from '@/components/ActivityFilters'
import ActivityItem, { type ActivityRow } from '@/components/ActivityItem'
import { UrlPagination } from '@/components/Pagination'

const PAGE_SIZES = [10, 25, 50, 100]   // same choices as the Per page selector

const LIVE_TABLES = ['audit_log']

// The alert an entry is about, and how many people were notified about it
const WITH_LINKS = '*, alert:alerts(id, severity, title, resolved_at, device_name, device_ip), notifications(count)'
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export const dynamic = 'force-dynamic'

type Params = { page?: string; size?: string; type?: string; q?: string; entry?: string }

// Newest first, one page per request: ?page=2&size=50 (25 per page by default)
export default async function AuditLogPage({ searchParams }: { searchParams: Promise<Params> }) {
  // The middleware checks this too; this page reads with the server key, so check again here
  const me = await getCurrentProfile()
  if (!me || accountState(me) !== 'active' || !can(me.role, 'audit.view')) {
    return <div className="card"><div className="notif-empty">Only Network Admins can see the activity log.</div></div>
  }

  const sp = await searchParams
  const size = PAGE_SIZES.includes(Number(sp.size)) ? Number(sp.size) : 25
  let page = Math.max(1, Math.floor(Number(sp.page)) || 1)
  const type = ACTIVITY_FILTERS.some(f => f.key === sp.type) ? sp.type! : 'all'
  const entry = UUID.test(sp.entry ?? '') ? sp.entry! : null
  // Without the characters that have a meaning in a filter
  const q = (typeof sp.q === 'string' ? sp.q : '').replace(/[%_*,()"\\:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)

  const db = createServerClient()
  const fetchPage = (p: number, columns: string) => {
    let query = db.from('audit_log').select(columns, { count: 'exact' })
    if (entry) query = query.eq('id', entry)
    if (type !== 'all') query = query.or(CATEGORY_PREFIXES[type as keyof typeof CATEGORY_PREFIXES].map(x => `action.like."${x}*"`).join(','))
    if (q) query = query.or(['user_name', 'action', 'object_name'].map(c => `${c}.ilike."*${q}*"`).join(','))
    return query.order('logged_at', { ascending: false }).order('id', { ascending: false })
      .range((p - 1) * size, p * size - 1)
  }
  let columns = WITH_LINKS
  let res = await fetchPage(page, columns)
  // A page past the end is reported as an error (416); ask again for the first one to learn the total
  if (res.error?.code === 'PGRST103') { page = 1; res = await fetchPage(page, columns) }
  if (res.error) {                     // before migration_accounts.sql
    columns = '*'
    res = await fetchPage(page, columns)
    if (res.error?.code === 'PGRST103') { page = 1; res = await fetchPage(page, columns) }
  }
  // Past the last page (e.g. an old link): show the last page instead
  const pages = Math.max(1, Math.ceil((res.count ?? 0) / size))
  if (!res.error && page > pages) { page = pages; res = await fetchPage(page, columns) }
  const entries = (res.data ?? []) as unknown as ActivityRow[]
  const total = res.count ?? entries.length

  return (
    <>
      <LiveRefresh tables={LIVE_TABLES} />
      <div className="card">
        <ActivityFilters type={type} q={q} />

        {entry && (
          <div className="notif-note" style={{ margin: 16 }}>
            Showing the activity linked from a notification. <Link className="notif-link" href="/auditlog">Show all activity</Link>
          </div>
        )}
        {res.error && (
          <div className="notif-note err" style={{ margin: 16 }} role="alert">
            The activity log could not be loaded. This page tries again by itself.
          </div>
        )}

        <div className="notif-list page" role="list">
          {entries.map(e => <ActivityItem key={e.id} e={e} />)}
          {!res.error && entries.length === 0 && (
            <div className="notif-empty">
              {entry ? 'This entry is no longer in the log.' : q || type !== 'all' ? 'No activity matches this filter.' : 'No activity yet.'}
            </div>
          )}
        </div>
        {total > 0 && !entry && <UrlPagination page={page} pageSize={size} total={total} label="entries" />}
      </div>
    </>
  )
}
