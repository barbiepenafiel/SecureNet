// Server-only: where email links come back to. Supabase also checks the
// address against Authentication → URL Configuration → Redirect URLs.
export type EmailFlow = 'invite' | 'recovery'

export function confirmUrl(req: Request, flow: EmailFlow): string {
  const base = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, '') || new URL(req.url).origin
  return `${base}/auth/confirm/${flow}`
}
