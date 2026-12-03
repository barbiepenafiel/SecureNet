'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/components/AuthProvider'
import NotificationItem from '@/components/NotificationItem'
import {
  listNotifications, unreadCount, markRead, markUnread, clearOne, markAllRead,
  isMissingColumn, MIGRATION_FILE, MARK_UNREAD_MIGRATION_FILE, type AppNotification,
} from '@/lib/notifications'
import { gated } from '@/lib/gated'
import { mergeLive, subscribeNotifications } from '@/lib/notification-live'

const DROPDOWN_LIMIT = 15
const POLL_MS = 30_000          // backup in case Realtime isn't enabled

// Bell in the top bar: red badge with the unread count, dropdown with the
// latest notifications: the monitoring agent's alerts and the user's own
// account notifications. Read / cleared state is saved per user.
export default function NotificationBell() {
  const { profile } = useAuth()
  const userId = profile?.id ?? null

  const [open, setOpen]       = useState(false)
  const [tab, setTab]         = useState<'all' | 'unread'>('all')
  const [items, setItems]     = useState<AppNotification[]>([])
  const [count, setCount]     = useState(0)
  const [loaded, setLoaded]   = useState(false)
  const [missing, setMissing] = useState(false)
  const [error, setError]     = useState('')
  const [ring, setRing]       = useState(false)
  const [live, setLive]       = useState(true)

  const wrapRef  = useRef<HTMLDivElement>(null)
  const tabRef   = useRef(tab)
  tabRef.current = tab
  const reqId = useRef(0)                 // only the newest answer is shown

  const load = useCallback(async () => {
    const id = ++reqId.current
    const [list, n] = await Promise.all([
      listNotifications({ limit: DROPDOWN_LIMIT, unreadOnly: tabRef.current === 'unread' }),
      unreadCount(),
    ])
    if (id !== reqId.current) return
    setMissing(list.missingMigration)
    setError(list.error ? 'Notifications could not be loaded.' : '')
    if (!list.error) setItems(list.items)       // keep what is on screen when a refresh fails
    if (n != null) setCount(n)
    setLoaded(true)
  }, [])

  // Replaced for each signed-in user below; alerts come in bursts, so one re-read per 2 s
  const gate = useRef<ReturnType<typeof gated> | null>(null)
  const reloadSoon = useCallback(() => gate.current?.(), [])

  // Initial load, live updates, backup polling
  useEffect(() => {
    if (!userId) return
    // Another user on this tab never sees the previous user's list
    setItems([]); setCount(0); setLoaded(false); setError('')
    load()
    const g = gate.current = gated(load, 2_000)
    const ringNow = () => { setRing(true); setTimeout(() => setRing(false), 1200) }
    const stop = subscribeNotifications(supabase, userId, 'bell', {
      onRow(row, isNew) {
        // Show it at once; the list and the count are re-read right after
        setItems(prev => mergeLive(prev, row as AppNotification, { limit: DROPDOWN_LIMIT, unreadOnly: tabRef.current === 'unread' }))
        if (isNew) ringNow()
        reloadSoon()
      },
      onAlert(isNew) { if (isNew) ringNow(); reloadSoon() },
      onState: reloadSoon,
      onStatus(ok) { setLive(ok); if (ok) reloadSoon() },     // connected (again): pick up anything missed
    })
    const poll = setInterval(g, POLL_MS)
    const gen = reqId
    return () => {
      stop()
      gen.current++                                           // drop answers still on their way
      clearInterval(poll)
      g.cancel()
    }
  }, [userId, load, reloadSoon])

  // Switching All / Unread, and opening, refresh the list
  useEffect(() => { if (open && userId) load() }, [open, tab, userId, load])

  // Close on outside click / tap and on Escape
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown, { passive: true })
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  async function handleRead(target: AppNotification) {
    if (!userId) return
    const wasUnread = items.some(n => n.key === target.key && !n.read)
    setItems(prev => tab === 'unread'
      ? prev.filter(n => n.key !== target.key)
      : prev.map(n => n.key === target.key ? { ...n, read: true } : n))
    if (wasUnread) setCount(c => Math.max(0, c - 1))
    const err = await markRead(userId, target)
    if (err) { setError('That could not be saved.'); load() }
  }

  async function handleUnread(target: AppNotification) {
    if (!userId) return
    const wasRead = items.some(n => n.key === target.key && n.read && !n.cleared)
    setItems(prev => prev.map(n => n.key === target.key ? { ...n, read: false } : n))
    if (wasRead) setCount(c => c + 1)
    const err = await markUnread(userId, target)
    if (err) {
      setError(isMissingColumn(err) ? `Mark as unread needs ${MARK_UNREAD_MIGRATION_FILE} to be run in Supabase.` : 'That could not be saved.')
      load()
    }
  }

  async function handleClear(target: AppNotification) {
    if (!userId) return
    const wasUnread = items.some(n => n.key === target.key && !n.read)
    setItems(prev => prev.filter(n => n.key !== target.key))
    if (wasUnread) setCount(c => Math.max(0, c - 1))
    const err = await clearOne(userId, target)
    if (err) { setError('That could not be saved.'); load() } else reloadSoon()   // fill the freed slot
  }

  async function handleMarkAll() {
    if (!userId) return
    setItems(prev => tab === 'unread' ? [] : prev.map(n => ({ ...n, read: true })))
    setCount(0)
    const err = await markAllRead(userId)
    if (err) setError('That could not be saved.')
    load()
  }

  if (!userId) return null

  const badge = count > 99 ? '99+' : String(count)

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`notif-bell${ring ? ' ring' : ''}${open ? ' active' : ''}`}
        onClick={() => setOpen(o => !o)}
        aria-label={count ? `Notifications, ${count} unread` : 'Notifications'}
        aria-haspopup="true"
        aria-expanded={open}
        title="Notifications"
        suppressHydrationWarning
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {count > 0 && <span className="notif-badge">{badge}</span>}
      </button>

      <div className={`notif-panel${open ? ' open' : ''}`} role="dialog" aria-label="Notifications" aria-hidden={!open}>
        <div className="notif-head">
          <div className="notif-head-title">
            Notifications
            {count > 0 && <span className="notif-head-count">{badge} unread</span>}
          </div>
          {!missing && count > 0 && (
            <button type="button" className="notif-link" onClick={handleMarkAll}>Mark all as read</button>
          )}
        </div>

        <div className="notif-tabs" role="tablist">
          {(['all', 'unread'] as const).map(t => (
            <button key={t} type="button" role="tab" aria-selected={tab === t}
              className={`notif-tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
              {t === 'all' ? 'All' : 'Unread'}
            </button>
          ))}
        </div>

        {missing && (
          <div className="notif-note">
            Read status isn&apos;t saved yet. Run <span className="mono">{MIGRATION_FILE}</span> in Supabase.
          </div>
        )}
        {error && !missing && (
          <div className="notif-note err" role="alert">{error} <button type="button" className="notif-link" onClick={load}>Try again</button></div>
        )}
        {!live && !error && <div className="notif-note" role="status">Live updates are reconnecting. The list still refreshes every 30 seconds.</div>}

        <div className="notif-list" role="list">
          {!loaded && <div className="notif-empty">Loading…</div>}
          {loaded && !error && items.length === 0 && (
            <div className="notif-empty">
              {tab === 'unread' ? 'You’re all caught up.' : 'No notifications yet.'}
            </div>
          )}
          {items.map(n => (
            <NotificationItem key={n.key} n={n} compact canChange={!missing}
              onRead={handleRead} onUnread={handleUnread} onClear={handleClear} />
          ))}
        </div>

        <div className="notif-foot">
          <Link href="/notifications" className="notif-link" onClick={() => setOpen(false)}>
            View all notifications
          </Link>
        </div>
      </div>
    </div>
  )
}
