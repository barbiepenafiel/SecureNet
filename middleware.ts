import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { accountState, type AccountState, type Profile, type Role } from '@/lib/roles'
import { decide, isOpenPath } from '@/lib/route-guard'
import { SessionCache, TIMED_OUT, isUnavailable, within } from '@/lib/session-cache'

// A slow database must not hold a page for 25 s (Vercel's limit): after this
// the visitor gets a "try again" page instead.
const CALL_MS = 4_000      // one call to Supabase
const TOTAL_MS = 8_000     // the whole check

const cache = new SessionCache()
const fetchWithin: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(CALL_MS) })

type Check = { state: AccountState | null; role: Role | null } | 'unavailable'

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname
  if (isOpenPath(path)) return NextResponse.next({ request: req })   // nothing to check

  let res = NextResponse.next({ request: req })
  const auth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      global: { fetch: fetchWithin },
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
          list.forEach(({ name, value }) => req.cookies.set(name, value))
          res = NextResponse.next({ request: req })
          list.forEach(({ name, value, options }) => res.cookies.set(name, value, options))
        },
      },
    },
  )

  async function check(): Promise<Check> {
    // Also refreshes the session cookie when it is about to expire. What the
    // cookie says is not trusted: it only counts if this exact token was verified.
    const { data: { session }, error: sErr } = await auth.auth.getSession()
    if (!session) return isUnavailable(sErr) ? 'unavailable' : { state: null, role: null }
    const known = cache.get(session.access_token)
    if (known) return { state: 'active', role: known }

    const { data: { user }, error } = await auth.auth.getUser(session.access_token)
    if (!user) return isUnavailable(error) ? 'unavailable' : { state: null, role: null }

    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { persistSession: false }, global: { fetch: fetchWithin } },
    )
    const { data, error: pErr } = await db.from('profiles').select('*').eq('id', user.id).maybeSingle()
    if (pErr) return 'unavailable'                     // can't tell whether this account may come in
    const profile = data as Profile | null
    // No profile = not an account an admin added
    const state = profile ? accountState(profile) : 'unverified'
    if (profile && state === 'active') cache.set(session.access_token, profile.role, session.expires_at)
    return { state, role: profile?.role ?? null }
  }

  const result = await within(TOTAL_MS, check().catch((): Check => 'unavailable'))
  // Responses keep a session cookie that was refreshed above
  const withCookies = (r: NextResponse) => { res.cookies.getAll().forEach(c => r.cookies.set(c)); return r }

  if (result === TIMED_OUT || result === 'unavailable') return withCookies(busy(path))

  const d = decide(path, result.state, result.role)
  if (d.do === 'deny') return withCookies(NextResponse.json({ error: d.error }, { status: d.status }))
  if (d.do === 'redirect') {
    const url = req.nextUrl.clone()
    url.pathname = d.to
    url.search = d.search ?? ''
    return withCookies(NextResponse.redirect(url))
  }
  return res
}

// Never lets anyone in unchecked, and never signs anyone out: just "try again"
function busy(path: string): NextResponse {
  const headers = { 'Retry-After': '10', 'Cache-Control': 'no-store' }
  if (path.startsWith('/api/')) {
    return NextResponse.json({ error: 'The database is not answering. Try again in a moment.' }, { status: 503, headers })
  }
  return new NextResponse(BUSY_PAGE, { status: 503, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } })
}

const BUSY_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="10"><title>SecureNet — try again</title><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#eef6f1;color:#0f2a17;font-family:Inter,system-ui,"Segoe UI",sans-serif}
main{max-width:420px;margin:16px;padding:32px;background:#fff;border:1px solid #d5e5db;border-top:4px solid #16a34a;border-radius:16px;text-align:center}
h1{font-size:20px;margin:0 0 10px}p{font-size:14px;line-height:1.6;color:#4b6355;margin:0 0 20px}
a{display:block;padding:13px;border-radius:10px;background:#15803d;color:#fff;font-weight:600;font-size:15px;text-decoration:none}</style></head>
<body><main role="alert"><h1>SecureNet is slow to respond</h1><p>The database did not answer in time. You are still signed in. This page tries again by itself every 10 seconds.</p><a href="">Try again now</a></main></body></html>`

export const config = {
  // Everything except Next internals and static files
  matcher: ['/((?!_next/static|_next/image|favicon.ico|images/|assets/|.*\\.(?:png|jpg|jpeg|svg|gif|webp|ico|css|js)$).*)'],
}
