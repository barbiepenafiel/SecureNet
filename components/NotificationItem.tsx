'use client'

import Link from 'next/link'
import { useAuth } from '@/components/AuthProvider'
import { alertDetails } from '@/lib/alert-details'
import { SEVERITY, formatWhen, type AppNotification } from '@/lib/notifications'

export function SeverityIcon({ severity, size = 16 }: { severity: 'crit' | 'warn' | 'info'; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
  if (severity === 'crit') return (
    <svg {...common}><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" /></svg>
  )
  if (severity === 'warn') return (
    <svg {...common}><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
  )
  return (
    <svg {...common}><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
  )
}

interface Props {
  n: AppNotification
  canChange: boolean                 // false before the migration is run
  onRead: (n: AppNotification) => void
  onClear: (n: AppNotification) => void
  onUnread?: (n: AppNotification) => void   // "Mark as unread" on a read item
  compact?: boolean                 // dropdown (true) vs history page
}

export default function NotificationItem({ n, canChange, onRead, onClear, onUnread, compact }: Props) {
  const { can } = useAuth()
  const alert = n.source === 'alert' ? n.item : null
  const own = n.source === 'account' ? n.item : null
  const a = n.item
  const desc = alert ? alert.root_cause : own?.body
  const sev = SEVERITY[a.severity] ?? SEVERITY.info
  const d = alert ? alertDetails(alert) : null
  const when = formatWhen(a.created_at)
  const unread = !n.read

  return (
    <div
      className={`notif-item${unread ? ' unread' : ''}${compact ? ' compact' : ''}${n.cleared ? ' cleared' : ''}`}
      onClick={() => { if (unread && canChange) onRead(n) }}
      role="listitem"
    >
      <div className="notif-icon" style={{ color: sev.color, background: sev.tint }}>
        <SeverityIcon severity={a.severity} />
      </div>

      <div className="notif-main">
        <div className="notif-top">
          <span className="notif-title">{a.title}</span>
          {unread && <span className="notif-dot" aria-label="Unread" />}
        </div>
        {desc && <div className="notif-desc">{desc}</div>}
        <div className="notif-meta">
          <span className="notif-sev" style={{ color: sev.color, background: sev.tint }}>{sev.label}</span>
          {(n.label || !alert) && <span className="notif-sev" style={{ color: 'var(--text2)', background: 'var(--surface3)' }}>{n.label ?? 'Account'}</span>}
          {d && d.ip !== '—' && (
            <span className="notif-device" title={`${d.name} · ${d.ip}`}>
              {d.name} · <span className="mono">{d.ip}</span>
            </span>
          )}
          <span className="notif-time" title={new Date(a.created_at).toLocaleString()}>
            {when.absolute} · {when.relative}
          </span>
          <span className="notif-state">
            {n.cleared ? 'Cleared' : unread ? 'Unread' : 'Read'}
            {alert?.resolved_at ? ' · Resolved' : ''}
          </span>
          {alert && <Link className="notif-link" href={`/alerts?alert=${alert.id}`} style={{ fontSize: 11 }}>View alert</Link>}
          {own?.link && <Link className="notif-link" href={own.link} style={{ fontSize: 11 }}>Open</Link>}
          {own?.audit_id && can('audit.view') && (
            <Link className="notif-link" href={`/auditlog?entry=audit-${own.audit_id}`} style={{ fontSize: 11 }}>View activity</Link>
          )}
        </div>
      </div>

      {canChange && (
        <div className="notif-actions" onClick={e => e.stopPropagation()}>
          {unread && (
            <button type="button" className="notif-act" title="Mark as read" aria-label="Mark as read" onClick={() => onRead(n)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points="20 6 9 17 4 12" /></svg>
            </button>
          )}
          {!unread && !n.cleared && onUnread && (
            <button type="button" className="notif-act" title="Mark as unread" aria-label="Mark as unread" onClick={() => onUnread(n)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11" /><polyline points="2 7 12 13 16.5 10.3" /><circle cx="20" cy="5" r="3" fill="currentColor" /></svg>
            </button>
          )}
          {!n.cleared && (
            <button type="button" className="notif-act" title="Clear" aria-label="Clear notification" onClick={() => onClear(n)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
