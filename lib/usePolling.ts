'use client'

import { useEffect, useRef } from 'react'
import { gated, tabVisible } from '@/lib/gated'

// Calls `fn` every `ms` while the browser tab is visible, so a page keeps its
// data current without a manual refresh. Used alongside Supabase realtime as
// a backup for tables that don't have realtime enabled. Never starts a new
// call while the last one is still running. (The agent reports every 15–20 s,
// so polling faster than that only repeats the same answer.)
export function usePolling(fn: () => unknown, ms = 15_000) {
  const ref = useRef(fn)
  ref.current = fn

  useEffect(() => {
    const go = gated(() => ref.current(), 3_000, tabVisible)
    const t = setInterval(() => { if (tabVisible()) go() }, ms)
    // Catch up immediately when the user comes back to the tab
    const onVisible = () => { if (tabVisible()) go() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(t); go.cancel(); document.removeEventListener('visibilitychange', onVisible) }
  }, [ms])
}
