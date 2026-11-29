'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { authError } from '@/lib/auth-errors'
import { fromEmailLink } from '@/lib/session-kind'
import AuthShell, { CardLogo, ErrorBox, Field, StatusCard, Submit, passwordProblem } from '@/components/auth/AuthShell'

// Choose a password: after a reset link, or the first time for an account an
// admin added. The database turns off "must set a password" by itself when
// the password really changes (migration_accounts.sql).
export default function SetPasswordPage() {
  const [who, setWho] = useState<{ email: string; first: boolean } | null>(null)
  const [step, setStep] = useState<'checking' | 'form' | 'done' | 'expired' | 'offline'>('checking')
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errs, setErrs] = useState<{ pw?: string; confirm?: string }>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let gone = false
    ;(async () => {
      const { data: { user }, error } = await supabase.auth.getUser()
      if (gone) return
      if (!user) { setStep(error && /fetch|network/i.test(error.message) ? 'offline' : 'expired'); return }
      const { data } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle()
      const { data: { session } } = await supabase.auth.getSession()
      if (gone) return
      // Signed in with a password and nothing to set up: this needs a reset link
      if (!data?.must_set_password && !fromEmailLink(session?.access_token ?? '')) { setStep('expired'); return }
      setWho({ email: user.email ?? '', first: !!data?.must_set_password })
      setStep('form')
    })()
    return () => { gone = true }
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const next = { pw: passwordProblem(pw), confirm: pw === confirm ? undefined : 'The passwords do not match.' }
    setErrs(next)
    if (next.pw || next.confirm) return
    setBusy(true); setError(null)
    const { error } = await supabase.auth.updateUser({ password: pw })
    if (error) {
      setBusy(false)
      if (['session_not_found', 'session_expired', 'user_not_found'].includes(error.code ?? '') || error.name === 'AuthSessionMissingError') { setStep('expired'); return }
      setError(authError(error))
      return
    }
    setPw(''); setConfirm('')
    if (who?.first) {
      await supabase.auth.signOut({ scope: 'others' }).catch(() => {})
      setBusy(false)
      setStep('done')
      return
    }
    // A reset signs out everywhere, here too: sign in again with the new password
    const { error: out } = await supabase.auth.signOut({ scope: 'global' })
    if (out) await supabase.auth.signOut({ scope: 'local' })
    window.location.replace('/login?reset=1')
  }

  async function cancel() {
    await supabase.auth.signOut({ scope: 'local' })
    window.location.href = '/login'
  }

  return (
    <AuthShell>
      <form onSubmit={submit} className="lg-card" noValidate aria-describedby={error ? 'sp-error' : undefined}>
        <CardLogo/>

        {step === 'checking' && <p className="lg-subtitle lg-center" role="status">Loading…</p>}

        {step === 'form' && who && (
          <>
            <h2 className="lg-title">{who.first ? 'Choose your password' : 'Set a new password'}</h2>
            <p className="lg-subtitle">
              For <strong>{who.email}</strong>. {who.first
                ? 'Your email is verified. Set a password to finish setting up your account.'
                : 'You will be signed out everywhere and can then sign in with the new password.'}
            </p>
            {error && <ErrorBox id="sp-error">{error}</ErrorBox>}
            {/* Lets password managers save it for the right account */}
            <input type="email" autoComplete="username" value={who.email} readOnly hidden/>
            <Field id="pw" label="New password" type="password" value={pw} onChange={v => { setPw(v); setErrs(x => ({ ...x, pw: undefined })) }}
              error={errs.pw} hint="At least 8 characters, with letters and numbers." disabled={busy} autoComplete="new-password"/>
            <Field id="confirm" label="Confirm new password" type="password" value={confirm} onChange={v => { setConfirm(v); setErrs(x => ({ ...x, confirm: undefined })) }}
              error={errs.confirm} disabled={busy} autoComplete="new-password"/>
            <Submit busy={busy} busyText="Saving…">Save password</Submit>
            <div className="lg-foot"><button type="button" className="lg-link" onClick={cancel} disabled={busy}>Sign out</button></div>
          </>
        )}

        {step === 'done' && (
          <>
            <StatusCard kind="ok" title="Your account is ready">
              Use your email and this password the next time you sign in.
            </StatusCard>
            <a className="lg-submit" href="/">Continue to SecureNet</a>
          </>
        )}

        {step === 'expired' && (
          <>
            <StatusCard kind="err" title="A valid link is needed">
              The link expired, was already used, or this page was opened without one. Open the newest link from your email, or request a new one.
            </StatusCard>
            <a className="lg-submit" href="/forgot-password">Request a new link</a>
          </>
        )}

        {step === 'offline' && (
          <>
            <StatusCard kind="err" title="Could not connect">Check your connection, then reload this page.</StatusCard>
            <button type="button" className="lg-submit" onClick={() => window.location.reload()}>Reload</button>
          </>
        )}
      </form>
    </AuthShell>
  )
}
