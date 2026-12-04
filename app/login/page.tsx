'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { authError } from '@/lib/auth-errors'
import AuthShell, { CardLogo, ErrorBox, Eye, Lock, Mail, Notice } from '@/components/auth/AuthShell'

// ── Page ─────────────────────────────────────────────────────────────────────
function LoginForm() {
  const params = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [linkExpired, setLinkExpired] = useState(false)
  const [fieldErr, setFieldErr] = useState<{ email?: string; password?: string }>({})

  // An expired email link that Supabase sent here instead of /auth/confirm
  useEffect(() => {
    if (/[#&]error_code=/.test(window.location.hash)) {
      setLinkExpired(true)
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    // Field checks before contacting the server
    const errs: { email?: string; password?: string } = {}
    if (!email.trim()) errs.email = 'Enter your email address.'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errs.email = 'Enter a valid email address.'
    if (!password) errs.password = 'Enter your password.'
    setFieldErr(errs)
    if (errs.email || errs.password) return

    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) {
      setError(authError(error))
      setBusy(false)
      return
    }
    await fetch('/api/users/me', { method: 'POST' }).catch(() => {})
    const next = params.get('next')
    // Full reload so the server sees the new session cookie
    window.location.href = next && /^\/(?![/\\])/.test(next) ? next : '/'
  }

  const trackCaps = (e: React.KeyboardEvent) => setCapsLock(e.getModifierState?.('CapsLock') ?? false)

  return (
    <AuthShell>
        <form onSubmit={submit} className="lg-card" noValidate aria-describedby={error ? 'lg-error' : undefined}>
          <CardLogo/>

          <h2 className="lg-title">Sign in</h2>
          <p className="lg-subtitle">Use your SecureNet staff account to access the monitoring dashboard.</p>

          {params.get('reset') === '1' && !error && !linkExpired && <Notice>Your password was changed. Sign in with the new one.</Notice>}
          {linkExpired && !error && (
            <Notice warn>That email link has expired or was already used. Sign in, or <Link className="lg-link" href="/forgot-password">reset your password</Link>. If you were invited, ask a Network Admin to resend the invitation.</Notice>
          )}
          {error && <ErrorBox id="lg-error">{error}</ErrorBox>}

          <div className="lg-field">
            <label htmlFor="email">Email address</label>
            <div className={`lg-input${fieldErr.email ? ' lg-input-bad' : ''}`}>
              <span className="lg-input-icon"><Mail/></span>
              <input id="email" type="email" autoComplete="email" inputMode="email" placeholder="name@dnsc.edu.ph"
                required disabled={busy} suppressHydrationWarning aria-invalid={!!fieldErr.email}
                aria-describedby={fieldErr.email ? 'email-err' : undefined}
                value={email} onChange={e => { setEmail(e.target.value); if (fieldErr.email) setFieldErr(f => ({ ...f, email: undefined })) }}/>
            </div>
            {fieldErr.email && <div id="email-err" className="lg-field-err">{fieldErr.email}</div>}
          </div>

          <div className="lg-field">
            <div className="lg-label-row">
              <label htmlFor="password">Password</label>
              <Link className="lg-link" href="/forgot-password">Forgot password?</Link>
            </div>
            <div className={`lg-input${fieldErr.password ? ' lg-input-bad' : ''}`}>
              <span className="lg-input-icon"><Lock/></span>
              <input id="password" type={showPw ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password"
                required disabled={busy} suppressHydrationWarning aria-invalid={!!fieldErr.password}
                aria-describedby={fieldErr.password ? 'password-err' : capsLock ? 'caps-hint' : undefined}
                onKeyUp={trackCaps} onKeyDown={trackCaps} onBlur={() => setCapsLock(false)}
                value={password} onChange={e => { setPassword(e.target.value); if (fieldErr.password) setFieldErr(f => ({ ...f, password: undefined })) }}/>
              <button type="button" className="lg-eye" onClick={() => setShowPw(s => !s)} disabled={busy} suppressHydrationWarning
                aria-label={showPw ? 'Hide password' : 'Show password'} aria-pressed={showPw} title={showPw ? 'Hide password' : 'Show password'}>
                <Eye off={showPw}/>
              </button>
            </div>
            {fieldErr.password
              ? <div id="password-err" className="lg-field-err">{fieldErr.password}</div>
              : capsLock && <div id="caps-hint" className="lg-field-hint">Caps Lock is on</div>}
          </div>

          <button className="lg-submit" type="submit" disabled={busy} suppressHydrationWarning aria-busy={busy}>
            {busy ? <><span className="lg-spinner" aria-hidden="true"/>Signing in…</> : 'Sign in'}
          </button>

          <div className="lg-foot">
            <Lock/><span>No account? Ask a Network Admin to add you. <Link className="lg-link" href="/about">About SecureNet</Link></span>
          </div>
        </form>

    </AuthShell>
  )
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>
}
