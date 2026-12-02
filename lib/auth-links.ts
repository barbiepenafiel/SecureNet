// Where email links come back to. Supabase also checks the
// address against Authentication → URL Configuration → Redirect URLs.
export type EmailFlow = 'invite' | 'recovery'

// The public address of the site. Not the one the admin happens to be using:
// on Vercel every address except the production one asks visitors to log in
// to Vercel (Deployment Protection), so a link to it would stop the person
// who was invited.
export function siteUrl(fallbackOrigin: string): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim()
  if (explicit) return explicit.replace(/\/+$/, '')
  const production = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL
  if (production) return `https://${production.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`
  return fallbackOrigin                      // local development
}

export function confirmUrl(req: Request, flow: EmailFlow): string {
  return `${siteUrl(new URL(req.url).origin)}/auth/confirm/${flow}`
}
