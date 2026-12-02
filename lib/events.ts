// Every kind of event in SecureNet. Same keys, labels and categories as the
// event_types table (supabase/migration_events.sql): the activity log and the
// notifications both use it, and tests/app.test.mjs fails if they differ.
// (Sign-ins and sign-outs: supabase/migration_signins.sql.)
// (No imports, so the tests can load it.)

export type EventCategory = 'network' | 'alerts' | 'users' | 'sessions' | 'devices' | 'settings' | 'other'
export type EventNotify = 'everyone' | 'admins' | 'target' | 'none'

interface EventDef { label: string; category: EventCategory; severity: 'crit' | 'warn' | 'info'; notify: EventNotify }

export const EVENTS = {
  'device.offline':             { label: 'Device Offline',           category: 'network',  severity: 'crit', notify: 'everyone' },
  'device.online':              { label: 'Device Back Online',       category: 'network',  severity: 'info', notify: 'everyone' },
  'device.unreachable':         { label: 'Device Unreachable',       category: 'network',  severity: 'warn', notify: 'everyone' },
  'device.reachable':           { label: 'Device Reachable Again',   category: 'network',  severity: 'info', notify: 'everyone' },
  'device.discovered':          { label: 'New Device Discovered',    category: 'network',  severity: 'info', notify: 'everyone' },
  'device.latency':             { label: 'High Latency',             category: 'network',  severity: 'warn', notify: 'everyone' },
  'device.flapping':            { label: 'Device Flapping',          category: 'network',  severity: 'warn', notify: 'everyone' },
  'device.resource':            { label: 'High CPU or Memory',       category: 'network',  severity: 'warn', notify: 'everyone' },
  'snmp.offline':               { label: 'SNMP Not Responding',      category: 'network',  severity: 'crit', notify: 'everyone' },
  'snmp.online':                { label: 'SNMP Responding Again',    category: 'network',  severity: 'info', notify: 'everyone' },
  'agent.offline':              { label: 'Monitoring Agent Offline', category: 'network',  severity: 'crit', notify: 'everyone' },
  'alert.raised':               { label: 'Alert Raised',             category: 'network',  severity: 'warn', notify: 'everyone' },
  'alert.acknowledged':         { label: 'Alert Acknowledged',       category: 'alerts',   severity: 'info', notify: 'none' },
  'alert.resolved':             { label: 'Alert Resolved',           category: 'alerts',   severity: 'info', notify: 'none' },
  'alert.reopened':             { label: 'Alert Reopened',           category: 'alerts',   severity: 'info', notify: 'none' },
  'alert.suppressed':           { label: 'Alert Suppressed',         category: 'alerts',   severity: 'info', notify: 'none' },
  'alert.unsuppressed':         { label: 'Alert Unsuppressed',       category: 'alerts',   severity: 'info', notify: 'none' },
  'account.invited':            { label: 'User Invited',             category: 'users',    severity: 'info', notify: 'none' },
  'account.invite_resent':      { label: 'Setup Email Resent',       category: 'users',    severity: 'info', notify: 'none' },
  'account.email_verified':     { label: 'Email Verified',           category: 'users',    severity: 'info', notify: 'none' },
  'account.setup_completed':    { label: 'Account Setup Completed',  category: 'users',    severity: 'info', notify: 'admins' },
  'account.role_changed':       { label: 'Role Changed',             category: 'users',    severity: 'warn', notify: 'target' },
  'account.updated':            { label: 'User Updated',             category: 'users',    severity: 'info', notify: 'none' },
  'account.removed':            { label: 'User Removed',             category: 'users',    severity: 'warn', notify: 'none' },
  'security.password_changed':  { label: 'Password Changed',         category: 'users',    severity: 'warn', notify: 'target' },
  'session.signed_in':          { label: 'Signed In',                category: 'sessions', severity: 'info', notify: 'none' },
  'session.signed_out':         { label: 'Signed Out',               category: 'sessions', severity: 'info', notify: 'none' },
  'inventory.device_added':     { label: 'Device Added',             category: 'devices',  severity: 'info', notify: 'none' },
  'inventory.device_updated':   { label: 'Device Updated',           category: 'devices',  severity: 'info', notify: 'none' },
  'inventory.snmp_changed':     { label: 'SNMP Settings Changed',    category: 'devices',  severity: 'info', notify: 'none' },
  'settings.building_added':    { label: 'Building Added',           category: 'settings', severity: 'info', notify: 'none' },
  'settings.building_renamed':  { label: 'Building Renamed',         category: 'settings', severity: 'info', notify: 'none' },
  'settings.building_deleted':  { label: 'Building Deleted',         category: 'settings', severity: 'info', notify: 'none' },
  'settings.threshold_changed': { label: 'Threshold Changed',        category: 'settings', severity: 'info', notify: 'none' },
  'other':                      { label: 'Other',                    category: 'other',    severity: 'info', notify: 'none' },
} as const satisfies Record<string, EventDef>

export type EventType = keyof typeof EVENTS

// How each category looks in the activity log (same style as the notifications)
export const CATEGORY: Record<EventCategory, { label: string; color: string; tint: string }> = {
  network:  { label: 'Network',  color: 'var(--accent2)', tint: 'rgba(22, 163, 74, .10)' },
  alerts:   { label: 'Alert',    color: 'var(--warn)',    tint: 'rgba(217, 119, 6, .10)' },
  users:    { label: 'Account',  color: 'var(--info)',    tint: 'rgba(8, 145, 178, .10)' },
  sessions: { label: 'Sign-in',  color: 'var(--info)',    tint: 'rgba(8, 145, 178, .10)' },
  devices:  { label: 'Device',   color: 'var(--accent2)', tint: 'rgba(22, 163, 74, .10)' },
  settings: { label: 'Settings', color: 'var(--text2)',   tint: 'var(--surface3)' },
  other:    { label: 'Other',    color: 'var(--text2)',   tint: 'var(--surface3)' },
}

export const ACTIVITY_FILTERS: { key: 'all' | EventCategory; label: string }[] = [
  { key: 'all',      label: 'All' },
  { key: 'network',  label: 'Network events' },
  { key: 'alerts',   label: 'Alert actions' },
  { key: 'users',    label: 'Accounts & security' },
  { key: 'sessions', label: 'Sign-ins' },
  { key: 'devices',  label: 'Devices' },
  { key: 'settings', label: 'Settings' },
]

export const ACTIVITY_PERIODS: { key: string; label: string; days: number | null }[] = [
  { key: 'all',   label: 'All time',     days: null },
  { key: '24h',   label: 'Last 24 hours', days: 1 },
  { key: '7d',    label: 'Last 7 days',  days: 7 },
  { key: '30d',   label: 'Last 30 days', days: 30 },
]
