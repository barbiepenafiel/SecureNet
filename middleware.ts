import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { accountState, type Profile } from '@/lib/roles'
import { decide, isOpenPath } from '@/lib/route-guard'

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
  if (isOpenPath(path)) return res

  let profile: Profile | null = null
  if (user) {
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { persistSession: false } },
    )
    const { data, error } = await db.from('profiles').select('*').eq('id', user.id).maybeSingle()
    if (error) {
      // Can't tell whether this account may come in: don't let it in
      return path.startsWith('/api/')
        ? NextResponse.json({ error: 'Could not check your account. Try again.' }, { status: 503 })
        : new NextResponse('SecureNet could not check your account. Reload the page to try again.', { status: 503 })
    }
    profile = data as Profile | null
  }

  // No profile = not an account an admin added
  const d = decide(path, !user ? null : profile ? accountState(profile) : 'unverified', profile?.role ?? null)
  if (d.do === 'deny') return NextResponse.json({ error: d.error }, { status: d.status })
  if (d.do === 'redirect') {
    const url = req.nextUrl.clone()
    url.pathname = d.to
    url.search = d.search ?? ''
    const r = NextResponse.redirect(url)
    res.cookies.getAll().forEach(c => r.cookies.set(c))   // keep a session cookie refreshed above
    return r
  }
  return res
}

export const config = {
  // Everything except Next internals and static files
  matcher: ['/((?!_next/static|_next/image|favicon.ico|images/|assets/|.*\\.(?:png|jpg|jpeg|svg|gif|webp|ico|css|js)$).*)'],
}
