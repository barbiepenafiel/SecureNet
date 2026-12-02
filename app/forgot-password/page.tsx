'use client'

import { useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { authError } from '@/lib/auth-errors'
import { siteUrl } from '@/lib/auth-links'
import AuthShell, { CardLogo, ErrorBox, Field, StatusCard, Submit, isEmail } from '@/components/auth/AuthShell'

// Ask for a password reset link
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [fieldErr, setFieldErr] = useState<string>()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const to = email.trim().toLowerCase()
    if (!isEmail(to)) { setFieldErr('Enter a valid email address.'); return }
    setBusy(true); setError(null)
    const { error } = await supabase.auth.resetPasswordForEmail(to, {
      redirectTo: `${siteUrl(window.location.origin)}/auth/confirm/recovery`,
    })
    setBusy(false)
    if (error) { setError(authError(error)); return }
    setSentTo(to)      // same answer whether or not the account exists
  }

  return (
    <AuthShell>
      <form onSubmit={submit} className="lg-card" noValidate aria-describedby={error ? 'fp-error' : undefined}>
        <CardLogo/>
        {sentTo ? (
          <>
            <StatusCard kind="mail" title="Check your email">
              If <strong>{sentTo}</strong> has an account, we sent a link to reset its password. The link works once and expires, so use the newest email.
            </StatusCard>
            <p className="lg-alt">
              No email? Check your spam folder, or <button type="button" className="lg-link" onClick={() => setSentTo(null)}>try again</button> in a minute.
            </p>
          </>
        ) : (
          <>
            <h2 className="lg-title">Reset your password</h2>
            <p className="lg-subtitle">Enter your account&apos;s email address and we&apos;ll send you a reset link.</p>
            {error && <ErrorBox id="fp-error">{error}</ErrorBox>}
            <Field id="email" label="Email address" type="email" value={email} onChange={v => { setEmail(v); setFieldErr(undefined) }}
              error={fieldErr} disabled={busy} autoComplete="email" placeholder="name@dnsc.edu.ph"/>
            <Submit busy={busy} busyText="Sending…">Send reset link</Submit>
          </>
        )}
        <div className="lg-foot"><Link className="lg-link" href="/login">Back to sign in</Link></div>
      </form>
    </AuthShell>
  )
}
