import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { accountState, isAdminOnlyPath, type Profile } from '@/lib/roles'

// Signed out only (a signed-in user is sent to the dashboard)
const PUBLIC_PATHS = ['/login']
// Signed in or not: each shows its own "link expired / not valid" state
const isOpenPath = (path: string) =>
  path === '/forgot-password' || path === '/set-password' || path.startsWith('/auth/confirm/')

export async function middleware(req: NextRequest) {
  let res = NextResponse.next({ request: req })

  const auth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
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

  // Also refreshes the session cookie when it is about to expire
  const { data: { user } } = await auth.auth.getUser()

  const path = req.nextUrl.pathname
  const isApi = path.startsWith('/api/')
  const isPublic = PUBLIC_PATHS.includes(path)

  // Redirects keep a session cookie that was refreshed above
  const redirect = (pathname: string, search = '') => {
    const url = req.nextUrl.clone()
    url.pathname = pathname
    url.search = search
    const r = NextResponse.redirect(url)
    res.cookies.getAll().forEach(c => r.cookies.set(c))
    return r
  }

  if (isOpenPath(path)) return res

  if (!user) {
    if (isPublic) return res
    if (isApi) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
    return redirect('/login', path === '/' ? '' : `?next=${encodeURIComponent(path)}`)
  }

  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false } },
  )
  const { data, error } = await db.from('profiles').select('*').eq('id', user.id).maybeSingle()
  if (error) {
    // Can't tell whether this account may come in: don't let it in
    return isApi
      ? NextResponse.json({ error: 'Could not check your account. Try again.' }, { status: 503 })
      : new NextResponse('SecureNet could not check your account. Reload the page to try again.', { status: 503 })
  }
  const profile = data as Profile | null
  const state = profile ? accountState(profile) : 'unverified'

  if (state !== 'active') {
    if (isApi) return NextResponse.json({ error: 'Your account is not active yet' }, { status: 403 })
    const home = state === 'set_password' ? '/set-password' : '/no-access'
    return path === home ? res : redirect(home)
  }

  if (isPublic || path === '/no-access') return redirect('/')
  if (isAdminOnlyPath(path) && profile?.role !== 'net_admin') return redirect('/', '?denied=1')

  return res
}

export const config = {
  // Everything except Next internals and static files
  matcher: ['/((?!_next/static|_next/image|favicon.ico|images/|assets/|.*\\.(?:png|jpg|jpeg|svg|gif|webp|ico|css|js)$).*)'],
}
