'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ACTIVITY_FILTERS, ACTIVITY_PERIODS } from '@/lib/events'

// Tabs, period and search of the activity log. They live in the URL, so the
// database returns only matching entries (?type=users&period=7d&q=…).
export default function ActivityFilters({ type, period, q }: { type: string; period: string; q: string }) {
  const router = useRouter()
  const [text, setText] = useState(q)
  const [pending, startTransition] = useTransition()
  useEffect(() => { setText(q) }, [q])

  function go(next: { type?: string; period?: string }) {
    const p = new URLSearchParams()
    const t = next.type ?? type, per = next.period ?? period
    if (t !== 'all') p.set('type', t)
    if (per !== 'all') p.set('period', per)
    if (text.trim()) p.set('q', text.trim())
    startTransition(() => router.push(`/auditlog?${p}`, { scroll: false }))
  }

  return (
    <>
      <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div>Activity log</div>
          <div style={{ fontSize: 12, fontWeight: 400, color: 'var(--text3)', marginTop: 2 }} role="status">
            {pending ? 'Loading…' : 'Network events and what people did in SecureNet'}
          </div>
        </div>
        <form className="card-header-actions" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginLeft: 'auto' }} role="search"
          onSubmit={e => { e.preventDefault(); go({}) }}>
          <select suppressHydrationWarning className="form-select" style={{ width: 'auto' }} aria-label="Period" value={period}
            onChange={e => go({ period: e.target.value })}>
            {ACTIVITY_PERIODS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          <input suppressHydrationWarning className="form-input" style={{ width: 180 }} type="search" aria-label="Search activity"
            placeholder="Search activity…" value={text} onChange={e => setText(e.target.value)} />
          <button suppressHydrationWarning className="btn btn-sm" type="submit">Search</button>
        </form>
      </div>

      <div className="tabs notif-page-tabs" role="tablist">
        {ACTIVITY_FILTERS.map(f => (
          <button key={f.key} type="button" role="tab" aria-selected={type === f.key} suppressHydrationWarning
            className={`tab${type === f.key ? ' active' : ''}`} onClick={() => go({ type: f.key })}>
            {f.label}
          </button>
        ))}
      </div>
    </>
  )
}
