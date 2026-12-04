// Which page a request may open. Used by middleware.ts; the database applies
// the same account rule to the data (has_app_access()).
// (Only type imports, so the tests can load it.)
import type { AccountState, Role } from './roles'

export type Decision =
  | { do: 'allow' }
  | { do: 'redirect'; to: string; search?: string }
  | { do: 'deny'; status: 401 | 403; error: string }

const ADMIN_ONLY = ['/settings', '/auditlog', '/config']

export const isAdminOnlyPath = (path: string) => ADMIN_ONLY.some(p => path === p || path.startsWith(p + '/'))

// Signed in or not: the public landing page, and pages that show their own
// "link expired / not valid" state
export const isOpenPath = (path: string) =>
  path === '/about' || path === '/forgot-password' || path === '/set-password' || path.startsWith('/auth/confirm/')

// state: null = not signed in
export function decide(path: string, state: AccountState | null, role: Role | null): Decision {
  const isApi = path.startsWith('/api/')
  if (isOpenPath(path)) return { do: 'allow' }

  if (state === null) {
    if (path === '/login') return { do: 'allow' }
    if (isApi) return { do: 'deny', status: 401, error: 'Not signed in' }
    // The site's address shows visitors what SecureNet is; other pages ask them to sign in
    if (path === '/') return { do: 'redirect', to: '/about' }
    return { do: 'redirect', to: '/login', search: `?next=${encodeURIComponent(path)}` }
  }

  if (state !== 'active') {
    if (isApi) return { do: 'deny', status: 403, error: 'Your account is not active yet' }
    const home = state === 'set_password' ? '/set-password' : '/no-access'
    return path === home ? { do: 'allow' } : { do: 'redirect', to: home }
  }

  if (path === '/login' || path === '/no-access') return { do: 'redirect', to: '/' }
  if (isAdminOnlyPath(path) && role !== 'net_admin') return { do: 'redirect', to: '/', search: '?denied=1' }
  return { do: 'allow' }
}
