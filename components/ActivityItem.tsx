'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { SeverityIcon } from '@/components/NotificationItem'
import { CATEGORY, type EventCategory } from '@/lib/events'
import { SEVERITY, formatWhen } from '@/lib/notifications'
import type { ActivityRow } from '@/lib/database.types'

function CategoryIcon({ category }: { category: EventCategory }) {
  const common = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
  if (category === 'users') return <svg {...common}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" /></svg>
  if (category === 'alerts') return <SeverityIcon severity="warn" />
  if (category === 'sessions') return <svg {...common}><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><polyline points="10 17 15 12 10 7" /><line x1="15" y1="12" x2="3" y2="12" /></svg>
  if (category === 'devices') return <svg {...common}><rect x="3" y="4" width="18" height="7" rx="2" /><rect x="3" y="13" width="18" height="7" rx="2" /><path d="M7 7.5h.01M7 16.5h.01" /></svg>
  if (category === 'settings') return <svg {...common}><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>
  return <SeverityIcon severity="info" />
}

const has = (v: string | null | undefined) => !!v && v !== '—'

// One activity log entry, laid out like a notification
export default function ActivityItem({ e }: { e: ActivityRow }) {
  const look = CATEGORY[e.category] ?? CATEGORY.other
  const network = e.category === 'network'
  const severity = e.alert?.severity ?? (network ? e.severity : null)
  const sev = severity ? SEVERITY[severity] ?? SEVERITY.info : null
  const notified = e.notified ?? 0

  // Times are shown in the viewer's time zone, so only after mounting
  // (the server's zone is different), and "5 min ago" keeps counting
  const [when, setWhen] = useState<ReturnType<typeof formatWhen> | null>(null)
  useEffect(() => {
    const tick = () => setWhen(formatWhen(e.happened_at))
    tick()
    const t = setInterval(tick, 60_000)
    return () => clearInterval(t)
  }, [e.happened_at])

  return (
    <div className="notif-item" role="listitem">
      <div className="notif-icon" style={{ color: sev?.color ?? look.color, background: sev?.tint ?? look.tint }}>
        {severity ? <SeverityIcon severity={severity} /> : <CategoryIcon category={e.category} />}
      </div>

      <div className="notif-main">
        <div className="notif-top">
          <span className="notif-title">{e.label}</span>
        </div>
        <div className="notif-desc">{e.object}</div>
        {has(e.detail) && <div className="notif-desc">{e.detail}</div>}
        {(has(e.before_val) || has(e.after_val)) && (
          <div className="notif-desc activity-change">
            {has(e.before_val) && <span className="activity-before">{e.before_val}</span>}
            {has(e.before_val) && has(e.after_val) && <span aria-label="changed to">→</span>}
            {has(e.after_val) && <span className="activity-after">{e.after_val}</span>}
          </div>
        )}
        <div className="notif-meta">
          <span className="notif-sev" style={{ color: look.color, background: look.tint }}>{look.label}</span>
          {sev && <span className="notif-sev" style={{ color: sev.color, background: sev.tint }}>{sev.label}</span>}
          {e.alert?.device_name && (
            <span className="notif-device">
              {e.alert.device_name}{e.alert.device_ip && <> · <span className="mono">{e.alert.device_ip}</span></>}
            </span>
          )}
          <span className="notif-device">By {e.actor}</span>
          {has(e.ip) && <span className="mono">{e.ip}</span>}
          <span className="notif-time" title={when ? new Date(e.happened_at).toLocaleString() : undefined}>
            {when ? `${when.absolute} · ${when.relative}` : ' '}
          </span>
          {network
            ? <span className="notif-state">{e.alert?.suppressed ? 'Suppressed' : 'Shown to everyone'}</span>
            : notified > 0 && <span className="notif-state">Notified {notified} {notified === 1 ? 'person' : 'people'}</span>}
          {e.alert && <span className="notif-state">{e.alert.resolved_at ? 'Alert resolved' : 'Alert open'}</span>}
          {e.alert && <Link className="notif-link" href={`/alerts?alert=${e.alert.id}`} style={{ fontSize: 11 }}>View alert</Link>}
        </div>
      </div>
    </div>
  )
}
