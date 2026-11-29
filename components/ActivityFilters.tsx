'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ACTIVITY_FILTERS } from '@/lib/activity'

// Tabs and search of the activity log. Both live in the URL, so the server
// fetches only matching entries (?type=users&q=…).
export default function ActivityFilters({ type, q }: { type: string; q: string }) {
  const router = useRouter()
  const [text, setText] = useState(q)
  const [pending, startTransition] = useTransition()
  useEffect(() => { setText(q) }, [q])

  function go(nextType: string, nextQ: string) {
    const p = new URLSearchParams()
    if (nextType !== 'all') p.set('type', nextType)
    if (nextQ.trim()) p.set('q', nextQ.trim())
    startTransition(() => router.push(`/auditlog?${p}`, { scroll: false }))
  }

  return (
    <>
      <div className="card-header">
        <div>
          <div>Activity log</div>
          <div style={{ fontSize: 12, fontWeight: 400, color: 'var(--text3)', marginTop: 2 }}>
            What people did in SecureNet{pending ? ' · Loading…' : ''}
          </div>
        </div>
        <form className="card-header-actions" style={{ display: 'flex', gap: 8, marginLeft: 'auto' }} role="search"
          onSubmit={e => { e.preventDefault(); go(type, text) }}>
          <input suppressHydrationWarning className="form-input" style={{ width: 200 }} type="search" aria-label="Search activity"
            placeholder="Search activity…" value={text} onChange={e => setText(e.target.value)} />
          <button suppressHydrationWarning className="btn btn-sm" type="submit">Search</button>
        </form>
      </div>

      <div className="tabs notif-page-tabs" role="tablist">
        {ACTIVITY_FILTERS.map(f => (
          <button key={f.key} type="button" role="tab" aria-selected={type === f.key} suppressHydrationWarning
            className={`tab${type === f.key ? ' active' : ''}`} onClick={() => go(f.key, text)}>
            {f.label}
          </button>
        ))}
      </div>
    </>
  )
}
