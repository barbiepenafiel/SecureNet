// Supabase Auth errors → what to tell the person. Raw messages are not shown.
interface AuthErr { code?: string; status?: number; message?: string }

const RATE = 'Too many requests. Wait a few minutes, then try again.'
const NOT_SENT = 'The email could not be sent. Try again later, or ask a Network Admin to check the email settings.'

export const isRateLimit = (e: AuthErr) => e.status === 429 || /rate_limit/.test(e.code ?? '')

export function authError(e: AuthErr): string {
  switch (e.code) {
    case 'invalid_credentials':    return 'Wrong email or password.'
    case 'email_not_confirmed':    return 'Open the invitation link in your email first. Ask a Network Admin to resend it if needed.'
    case 'email_address_invalid':
    case 'validation_failed':      return 'Enter a valid email address.'
    case 'email_address_not_authorized': return NOT_SENT
    case 'user_already_exists':
    case 'email_exists':           return 'An account with this email already exists. Sign in or reset your password.'
    case 'weak_password':          return 'That password is too weak. Use a longer one with letters and numbers.'
    case 'same_password':          return 'Choose a password different from your current one.'
    case 'reauthentication_needed':
    case 'session_not_found':
    case 'session_expired':        return 'For your security, request a new reset link to change your password.'
    case 'user_banned':            return 'This account is disabled. Contact a Network Admin.'
  }
  if (isRateLimit(e)) return RATE
  if (/fetch|network/i.test(e.message ?? '')) return 'Could not reach the server. Check your connection and try again.'
  if (/error sending/i.test(e.message ?? '')) return NOT_SENT
  return 'Something went wrong. Try again.'
}

export const INVITED_NOT_SENT = 'The account was added but the email could not be sent. Check the email settings (see DEPLOYMENT.md), then use Resend email.'

// For admins (Settings → Roles & Access): say what to fix
export function inviteError(e: AuthErr): string {
  if (e.code === 'email_exists' || e.code === 'user_already_exists') return 'This email already has a sign-in account. Remove it in Supabase → Authentication, then add it again.'
  if (isRateLimit(e)) return 'Email limit reached. Wait a few minutes, or set up custom SMTP in Supabase (see DEPLOYMENT.md).'
  if (e.code === 'email_address_not_authorized' || (e.status ?? 0) >= 500 || /error sending/i.test(e.message ?? '')) {
    return 'Supabase could not send the email. Set up custom SMTP in Supabase → Authentication → Emails (see DEPLOYMENT.md).'
  }
  return authError(e)
}
