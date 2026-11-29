'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { gated, tabVisible } from '@/lib/gated'

// Keeps a server-rendered page current without a manual refresh:
// re-renders when any of the given tables change (Supabase realtime), and
// every `intervalMs` as a fallback in case realtime isn't enabled for a table.
// Re-rendering runs the page's queries again, so it happens at most every 5 s.
export default function LiveRefresh({ tables, intervalMs = 30_000 }: { tables: string[]; intervalMs?: number }) {
  const router = useRouter()

  useEffect(() => {
    const refresh = gated(() => router.refresh(), 5_000, tabVisible)

    const ch = supabase.channel(`live-refresh-${tables.join('-')}`)
    for (const table of tables) {
      ch.on('postgres_changes', { event: '*', schema: 'public', table }, refresh)
    }
    ch.subscribe()

    const timer = setInterval(refresh, intervalMs)

    return () => {
      supabase.removeChannel(ch)
      clearInterval(timer)
      refresh.cancel()
    }
  }, [router, tables, intervalMs])

  return null
}
