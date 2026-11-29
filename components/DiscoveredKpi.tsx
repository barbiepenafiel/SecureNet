'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase' // used for real-time subscription only

type Row = { ip: string; responded: boolean; mac: string | null }

function tally(rows: Row[]) {
  const seen = new Set<string>()
  const unique = rows.filter(r => { if (seen.has(r.ip)) return false; seen.add(r.ip); return true })
  return { total: unique.length, icmp: unique.filter(r => r.responded).length, arp: unique.filter(r => r.mac !== null).length }
}

export default function DiscoveredKpi() {
  const [total,    setTotal]    = useState<number | null>(null)
  const [icmp,     setIcmp]     = useState(0)
  const [arp,      setArp]      = useState(0)
  const [scanning, setScanning] = useState(false)

  function apply(rows: Row[]) {
    const t = tally(rows)
    setTotal(t.total); setIcmp(t.icmp); setArp(t.arp)
  }

  async function load() {
    try {
      const res = await fetch('/api/scan')
      const d = await res.json()
      apply(d.results ?? [])
    } catch {
      setTotal(0)
    }
  }

  useEffect(() => {
    load()

    // Listen for scan completions broadcast by NetworkScanCard / DevicesPage
    function onScanComplete(e: Event) {
      const rows: Row[] = (e as CustomEvent).detail?.results ?? []
      if (rows.length) apply(rows)
      else load()
    }
    window.addEventListener('nms:scan-complete', onScanComplete)

    // Supabase real-time (when table exists)
    const ch = supabase
      .channel('discovered-kpi-rt')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'scan_results' }, load)
      .subscribe()

    // Fallback poll (the Network Scan card shares its results with this one)
    const poll = setInterval(() => { if (document.visibilityState === "visible") load() }, 60_000)

    return () => {
      window.removeEventListener('nms:scan-complete', onScanComplete)
      clearInterval(poll)
      supabase.removeChannel(ch)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="kpi kpi-ok">
      <div className="kpi-inner">
        <div>
          <div className="kpi-label">Discovered Hosts</div>
          <div className="kpi-value" style={{ color: 'var(--accent)' }}>
            {total === null ? (scanning ? '…' : '—') : total}
          </div>
          <div className="kpi-sub">
            {scanning ? 'Scanning network…' : `ICMP ${icmp} · ARP ${arp}`}
          </div>
        </div>
        <div className="kpi-icon kpi-icon-ok">◎</div>
      </div>
    </div>
  )
}
