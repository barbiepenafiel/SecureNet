// Activity log (audit_log): what each kind of entry is called and how it looks.
// Same labels, colors and layout as the notifications.

export type ActivityCategory = 'users' | 'alerts' | 'devices' | 'settings' | 'other'

export const CATEGORY: Record<ActivityCategory, { label: string; color: string; tint: string }> = {
  users:    { label: 'Account',  color: 'var(--info)',    tint: 'rgba(8, 145, 178, .10)' },
  alerts:   { label: 'Alert',    color: 'var(--warn)',    tint: 'rgba(217, 119, 6, .10)' },
  devices:  { label: 'Device',   color: 'var(--accent2)', tint: 'rgba(22, 163, 74, .10)' },
  settings: { label: 'Settings', color: 'var(--text2)',   tint: 'var(--surface3)' },
  other:    { label: 'Other',    color: 'var(--text2)',   tint: 'var(--surface3)' },
}

// How the action text starts, per category
export const CATEGORY_PREFIXES: Record<Exclude<ActivityCategory, 'other'>, string[]> = {
  users:    ['User ', 'Account ', 'Email ', 'Password ', 'Setup '],
  alerts:   ['Alert '],
  devices:  ['Device ', 'SNMP '],
  settings: ['Building ', 'Threshold '],
}

export function activityCategory(action: string): ActivityCategory {
  for (const [c, prefixes] of Object.entries(CATEGORY_PREFIXES)) {
    if (prefixes.some(p => action.startsWith(p))) return c as ActivityCategory
  }
  return 'other'
}

export const ACTIVITY_FILTERS: { key: string; label: string }[] = [
  { key: 'all',      label: 'All' },
  { key: 'users',    label: 'Accounts' },
  { key: 'alerts',   label: 'Alert actions' },
  { key: 'devices',  label: 'Devices' },
  { key: 'settings', label: 'Settings' },
]
