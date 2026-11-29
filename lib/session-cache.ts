// Account checks that just succeeded, so a page's many small requests don't
// each ask the database again (middleware.ts). (Only type imports.)
//
//   • keyed by the whole access token: a token that was not verified is never found
//   • only accounts that may use SecureNet are kept; everyone else is checked every time
//   • 10 seconds: that long a removed or demoted user can still open pages.
//     The data itself is not affected — row-level security checks every query.
import type { Role } from './roles'

const TTL_MS = 10_000
const MAX = 500

export class SessionCache {
  private m = new Map<string, { role: Role; until: number }>()

  get(token: string, now = Date.now()): Role | null {
    const hit = this.m.get(token)
    if (!hit) return null
    if (hit.until <= now) { this.m.delete(token); return null }
    return hit.role
  }

  // tokenExpiresAt: seconds (the token's own end of life)
  set(token: string, role: Role, tokenExpiresAt: number | undefined, now = Date.now()) {
    const until = Math.min(now + TTL_MS, (tokenExpiresAt ?? 0) * 1000)
    if (until <= now) return
    if (this.m.size >= MAX) {
      const oldest = this.m.keys().next().value
      if (oldest !== undefined) this.m.delete(oldest)
    }
    this.m.set(token, { role, until })
  }
}

// Supabase could not answer (as opposed to: not signed in)
export function isUnavailable(e: { name?: string; status?: number } | null | undefined): boolean {
  if (!e) return false
  return e.name === 'AuthRetryableFetchError' || e.name === 'AbortError' || e.name === 'TimeoutError'
    || e.status === 0 || e.status === 429 || (e.status ?? 0) >= 500
}

export const TIMED_OUT = Symbol('timed out')

// The answer, or TIMED_OUT after `ms`
export async function within<T>(ms: number, work: Promise<T>): Promise<T | typeof TIMED_OUT> {
  let t: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([work, new Promise<typeof TIMED_OUT>(r => { t = setTimeout(() => r(TIMED_OUT), ms) })])
  } finally { clearTimeout(t) }
}
