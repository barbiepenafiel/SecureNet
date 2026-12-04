// Content of the public landing page (/about). Facts come from README.md.
//
// Two links are set on Vercel (Settings → Environment Variables), so they can
// change without a code change. A section whose link is not set is left out
// instead of showing a broken button.
//   NEXT_PUBLIC_DEMO_VIDEO_URL  YouTube, Google Drive or .mp4 link to the demo video
//   NEXT_PUBLIC_MANUAL_URL      link to the PDF user manual

export const DEMO_VIDEO_URL = process.env.NEXT_PUBLIC_DEMO_VIDEO_URL?.trim() || null
export const MANUAL_URL = process.env.NEXT_PUBLIC_MANUAL_URL?.trim() || null
export const VERSION = '1.0 (December 2026)'

// A video link as something the page can play: YouTube and Google Drive in a
// frame, a video file in a <video> player
export function videoEmbed(url: string): { kind: 'frame' | 'file'; src: string } | null {
  try {
    const u = new URL(url)
    const host = u.hostname.replace(/^www\./, '')
    if (host === 'youtu.be') return { kind: 'frame', src: `https://www.youtube-nocookie.com/embed/${u.pathname.slice(1)}` }
    if (host.endsWith('youtube.com')) {
      const id = u.searchParams.get('v') ?? u.pathname.split('/').filter(Boolean).pop()
      return id ? { kind: 'frame', src: `https://www.youtube-nocookie.com/embed/${id}` } : null
    }
    if (host === 'drive.google.com') {
      const id = u.pathname.match(/\/d\/([^/]+)/)?.[1] ?? u.searchParams.get('id')
      return id ? { kind: 'frame', src: `https://drive.google.com/file/d/${id}/preview` } : null
    }
    if (/\.(mp4|webm)$/i.test(u.pathname)) return { kind: 'file', src: url }
    return null
  } catch { return null }
}

// Facts about how SecureNet works (not measurements)
// tone: [main colour, second colour] of the card's accent
export const FACTS: { icon: string; value: string; label: string; tone: [string, string] }[] = [
  { tone: ['#16a34a', '#22c55e'], icon: 'clock', value: '15 s', label: 'between device checks' },
  { tone: ['#0891b2', '#22d3ee'], icon: 'radar', value: '3 methods', label: 'ICMP, ARP and SNMP detection' },
  { tone: ['#d97706', '#fbbf24'], icon: 'bell', value: 'Real-time', label: 'alerts, without reloading' },
  { tone: ['#7c3aed', '#a78bfa'], icon: 'users', value: '2 roles', label: 'Network Admin and IT Staff' },
]

// `wide` features take two columns in the grid
export const FEATURES: { icon: string; title: string; text: string; wide?: boolean }[] = [
  { icon: 'radar', wide: true, title: 'Automatic network discovery', text: 'The agent sweeps the campus network with ICMP and ARP every 15 seconds and adds new devices on its own, with their MAC address and vendor. No device list to maintain by hand.' },
  { icon: 'bell', title: 'Real-time alerts', text: 'Outages, recoveries, high latency, flapping and CPU or memory limits appear in the bell at once, without reloading.' },
  { icon: 'pulse', title: 'Live device monitoring', text: 'Online, warning, unreachable or offline for every router, switch, server and client, with latency history.' },
  { icon: 'chip', title: 'SNMP health', text: 'Uptime, CPU, memory, storage and interface traffic over read-only SNMP v2c, including MikroTik routers.' },
  { icon: 'map', title: 'Topology and floor plans', text: 'See how devices connect per building, and where each one sits on floor plans drawn in the built-in designer.' },
  { icon: 'chart', wide: true, title: 'Reports and SLA', text: 'Uptime against target per device, downtime, incidents, latency trends and alert breakdowns for any period, filtered by location and type, and exportable as CSV.' },
  { icon: 'mail', title: 'Email alerts and daily report', text: 'Critical alerts, incident reports with downtime, and a daily network summary sent to chosen recipients.' },
  { icon: 'list', title: 'Audit trail', text: 'An append-only history of network events, alert actions, account changes, settings, and every sign-in and sign-out.' },
  { icon: 'shield', wide: true, title: 'Secure by design', text: 'Admin-only invitations, email verification, a required first password, reset by email, and access rules enforced by the database.' },
]

export const ROLES: { name: string; tag: string; can: string[] }[] = [
  { name: 'Network Admin', tag: 'Full control', can: [
    'Everything IT Staff can do',
    'Add, edit and delete devices and buildings',
    'Draw floor plans and set alert thresholds',
    'Invite users and assign roles',
    'Back up device configurations',
    'Read the full audit log, including sign-ins',
  ] },
  { name: 'IT Staff', tag: 'Monitor and respond', can: [
    'Dashboard, devices, topology and floor plans',
    'Real-time notifications and alerts',
    'Resolve and reopen alerts',
    'Traffic, SLA / uptime and reports',
  ] },
]

export const TEAM: { name: string; role: string; does: string }[] = [
  { name: 'Barbie T. Peñafiel', role: 'System Analyst', does: 'Gathers the requirements and designs the system' },
  { name: 'Kervin P. Remonde', role: 'Documentarian', does: 'Writes the documentation and the user manual' },
  { name: 'Christian Jericho P. Loquillano', role: 'Programmer', does: 'Builds the dashboard and the monitoring agent' },
]
