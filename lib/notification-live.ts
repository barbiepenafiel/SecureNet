// Live notifications: one Realtime subscription for the signed-in user, and
// the rules for merging what arrives into the list on screen.
// The database decides what a user may receive (row-level security); the
// user_id filter only saves traffic. The list is always re-read from the
// database shortly after, so a merge is never the final answer.
// (No imports, so the tests can load it.)

export interface LiveRow { key: string; source: 'alert' | 'account'; item: { id: number; created_at: string }; read: boolean; cleared: boolean }

interface Payload { eventType: string; new: Record<string, unknown> }
interface Channel {
  on(type: 'postgres_changes', filter: Record<string, unknown>, cb: (p: Payload) => void): Channel
  subscribe(cb?: (status: string) => void): Channel
}
export interface RealtimeClient {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  channel(name: string): any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  removeChannel(ch: any): unknown
}

// A `notifications` row as it appears in the list
// ("Mark as unread" keeps it unread until it is read or cleared again)
export function rowFromNotification(r: Record<string, unknown>): LiveRow {
  const markedUnread = r.marked_unread_at != null && r.cleared_at == null
  return {
    key: `account-${r.id}`, source: 'account',
    item: r as unknown as LiveRow['item'],
    read: !markedUnread && (r.read_at != null || r.cleared_at != null), cleared: r.cleared_at != null,
  }
}

// Newest first, each key once. An update replaces the row in place; a cleared
// row (and, in the unread tab, a read one) leaves the list.
export function mergeLive<T extends LiveRow>(list: T[], row: T, opts: { limit: number; unreadOnly?: boolean; includeCleared?: boolean }): T[] {
  const rest = list.filter(n => n.key !== row.key)
  const hidden = (row.cleared && !opts.includeCleared) || (opts.unreadOnly && row.read)
  if (hidden) return rest
  return [...rest, row]
    .sort((a, b) => Date.parse(b.item.created_at) - Date.parse(a.item.created_at) || b.item.id - a.item.id)
    .slice(0, opts.limit)
}

export function dedupe<T extends { key: string }>(list: T[]): T[] {
  const seen = new Set<string>()
  return list.filter(n => !seen.has(n.key) && !!seen.add(n.key))
}

interface Handlers {
  onRow(row: LiveRow, isNew: boolean): void      // one of this user's own notifications
  onAlert(isNew: boolean): void                  // a network alert was raised or changed
  onState(): void                                // read / cleared in another tab or device
  onStatus(live: boolean): void                  // true also after a reconnect: re-read what was missed
}

// → call the result to stop (sign-out, unmount, another user)
export function subscribeNotifications(client: RealtimeClient, userId: string, scope: string, h: Handlers): () => void {
  let stopped = false
  const mine = `user_id=eq.${userId}`
  const when = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => { if (!stopped) fn(...a) }

  const ch = (client.channel(`notifications-${scope}-${userId}`) as Channel)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: mine },
      when((p: Payload) => h.onRow(rowFromNotification(p.new), true)))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: mine },
      when((p: Payload) => h.onRow(rowFromNotification(p.new), false)))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'alerts' },
      when((p: Payload) => h.onAlert(p.eventType === 'INSERT' && !p.new?.suppressed)))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notification_reads', filter: mine }, when(() => h.onState()))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notification_cursor', filter: mine }, when(() => h.onState()))
    .subscribe(when((status: string) => {
      if (status === 'SUBSCRIBED') h.onStatus(true)
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') h.onStatus(false)
    }))

  return () => {
    if (stopped) return
    stopped = true
    client.removeChannel(ch)
  }
}
