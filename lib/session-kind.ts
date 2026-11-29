// Did this session come from an email link? (No imports, so the tests can load it.)
//
// Supabase lists how a session was opened in the access token's `amr` claim:
// a password sign-in is "password"; an invitation or reset link is "otp",
// "recovery", "invite" or similar. Used only to choose which screen to show —
// Supabase itself checks the session when the password is changed.

type Amr = string | { method?: string }

export function sessionMethods(accessToken: string): string[] {
  try {
    const part = accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const amr = JSON.parse(atob(part)).amr as Amr[] | undefined
    return (Array.isArray(amr) ? amr : []).map(a => (typeof a === 'string' ? a : a?.method ?? '')).filter(Boolean)
  } catch {
    return []
  }
}

// A plain password session has no business on "Set a new password"
export function fromEmailLink(accessToken: string): boolean {
  return sessionMethods(accessToken).some(m => m !== 'password')
}
