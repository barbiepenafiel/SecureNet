import Link from 'next/link'
import { createUserClient, getCurrentProfile } from '@/lib/auth-server'
import { accountState, can } from '@/lib/roles'
import { ACTIVITY_FILTERS, ACTIVITY_PERIODS } from '@/lib/events'
import type { ActivityRow } from '@/lib/database.types'
import LiveRefresh from '@/components/LiveRefresh'
import ActivityFilters from '@/components/ActivityFilters'
import ActivityItem from '@/components/ActivityItem'
import { UrlPagination } from '@/components/Pagination'

const PAGE_SIZES = [10, 25, 50, 100]   // same choices as the Per page selector

const LIVE_TABLES = ['audit_log', 'alerts']

const ENTRY = /^(audit-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|alert-\d{1,15})$/i

export const dynamic = 'force-dynamic'

type Params = { page?: string; size?: string; type?: string; period?: string; q?: string; entry?: string }

// People's actions and network events, newest first, one page per request.
// Read as the signed-in user: the database decides what they may see.
export default async function AuditLogPage({ searchParams }: { searchParams: Promise<Params> }) {
  const me = await getCurrentProfile()
  if (!me || accountState(me) !== 'active' || !can(me.role, 'audit.view')) {
    return <div className="card"><div className="notif-empty">Only Network Admins can see the activity log.</div></div>
  }

  const sp = await searchParams
  const size = PAGE_SIZES.includes(Number(sp.size)) ? Number(sp.size) : 25
  const type = ACTIVITY_FILTERS.find(f => f.key === sp.type)?.key ?? 'all'
  const period = ACTIVITY_PERIODS.find(p => p.key === sp.period) ?? ACTIVITY_PERIODS[0]
  const entry = ENTRY.test(sp.entry ?? '') ? sp.entry!.toLowerCase() : null
  const q = (typeof sp.q === 'string' ? sp.q : '').trim().slice(0, 80)

  const filter = {
    p_category: type === 'all' ? null : type,
    p_search: q || null,
    p_since: period.days ? new Date(Date.now() - period.days * 86_400_000).toISOString() : null,
  }
  const db = await createUserClient()
  const count = entry ? { data: 1, error: null } : await db.rpc('activity_count', filter)
  const total = Number(count.data ?? 0)
  // Past the last page (e.g. an old link): show the last page instead
  const page = Math.min(Math.max(1, Math.floor(Number(sp.page)) || 1), Math.max(1, Math.ceil(total / size)))
  const rows = await db.rpc('activity_feed', entry
    ? { p_entry: entry, p_limit: 1 }
    : { ...filter, p_limit: size, p_offset: (page - 1) * size })

  const error = rows.error ?? count.error
  const missing = error?.code === 'PGRST202'
  const entries = (rows.data ?? []) as ActivityRow[]

  return (
    <>
      <LiveRefresh tables={LIVE_TABLES} intervalMs={30_000} />
      <div className="card">
        <ActivityFilters type={type} period={period.key} q={q} />

        {entry && (
          <div className="notif-note" style={{ margin: 16 }}>
            Showing one linked entry. <Link className="notif-link" href="/auditlog">Show all activity</Link>
          </div>
        )}
        {error && (
          <div className="notif-note err" style={{ margin: 16 }} role="alert">
            {missing
              ? <>Run <span className="mono">supabase/migration_events.sql</span> in the Supabase SQL Editor to see the activity log.</>
              : 'The activity log could not be loaded. This page tries again by itself.'}
          </div>
        )}

        <div className="notif-list page" role="list">
          {entries.map(e => <ActivityItem key={e.key} e={e} />)}
          {!error && entries.length === 0 && (
            <div className="notif-empty">
              {entry ? 'This entry is not in the log.' : q || type !== 'all' || period.days ? 'No activity matches this filter.' : 'No activity yet.'}
            </div>
          )}
        </div>
        {total > 0 && !entry && !error && <UrlPagination page={page} pageSize={size} total={total} label="entries" />}
      </div>
    </>
  )
}
