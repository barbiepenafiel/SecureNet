'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { authError, isRateLimit } from '@/lib/auth-errors'
import { accountState, type Profile } from '@/lib/roles'
import AuthShell, { CardLogo, ErrorBox, StatusCard } from '@/components/auth/AuthShell'

// Every account email opens here: /auth/confirm/invite | recovery
//
// Two kinds of link are accepted:
//   • ?token_hash=…  (templates in supabase/email-templates) — used only when
//     the person presses the button, so a mail scanner that opens links can't
//     use it up
//   • Supabase's default templates: Supabase checks the link first, then sends
//     the browser here with ?code=…, #access_token=… or #error_code=…
type Flow = 'invite' | 'recovery'
type Link1 = { kind: 'hash'; token: string } | { kind: 'tokens'; access: string; refresh: string }
type Step = 'checking' | 'ready' | 'working' | 'done' | 'already' | 'expired' | 'otherBrowser' | 'failed'

// The address as it was opened: the Supabase client removes ?code= once it has
// used it, which can be before this page mounts
const OPENED = typeof window === 'undefined' ? null : new URL(window.location.href)

const TEXT: Record<Flow, { title: string; body: string; button: string; expired: string }> = {
  invite:   { title: 'Welcome to SecureNet', body: 'A Network Admin added you. Verify your email, then choose your password.', button: 'Verify and continue',
              expired: 'If you already chose a password, sign in. Otherwise ask a Network Admin to resend your invitation.' },
  recovery: { title: 'Reset your password', body: 'Continue to choose a new password.', button: 'Continue',
              expired: 'Request a new reset link and use the newest email.' },
}

export default function ConfirmPage() {
  const raw = useParams<{ flow: string }>().flow
  const flow = (raw in TEXT ? raw : null) as Flow | null
  const [step, setStep] = useState<Step>('checking')
  const [link, setLink] = useState<Link1 | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!flow) { setStep('expired'); return }
    const url = OPENED?.pathname === window.location.pathname ? OPENED : new URL(window.location.href)
    const q = new URLSearchParams(url.search)
    const h = new URLSearchParams(url.hash.slice(1))
    const token = q.get('token_hash'), access = h.get('access_token'), refresh = h.get('refresh_token')
    const failed = q.get('error_code') || q.get('error') || h.get('error_code') || h.get('error')

    // The address bar and history must not keep a usable link
    const clean = () => window.history.replaceState(null, '', window.location.pathname)

    let gone = false
    const go = (s: Step) => { if (!gone) setStep(s) }
    ;(async () => {
      // The Supabase client handles ?code= itself when it starts
      const hadCode = q.has('code')
      const { error: startErr } = await supabase.auth.initialize()
      // It removes a code it accepted. Still there = not used: no matching
      // request in this browser (whoever is signed in here is unrelated)
      const unused = new URLSearchParams(window.location.search).has('code')
      clean()
      if (failed) return go('expired')
      if (token) { if (!gone) setLink({ kind: 'hash', token }); return go('ready') }
      if (access && refresh) { if (!gone) setLink({ kind: 'tokens', access, refresh }); return go('ready') }
      if (hadCode && startErr) return go(/verifier/i.test(`${startErr.code ?? ''} ${startErr.name}`) ? 'otherBrowser' : 'expired')
      if (hadCode && unused) return go('otherBrowser')
      const { data } = await supabase.auth.getSession()
      go(hadCode && data.session ? 'done' : 'expired')
    })()
    return () => { gone = true }
  }, [flow])

  // Straight on to choosing the password
  useEffect(() => {
    if (step === 'done') window.location.replace('/set-password')
  }, [step])

  // An invitation opened again after the account was set up is not an error
  useEffect(() => {
    if (step !== 'expired' || flow !== 'invite') return
    let gone = false
    ;(async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      const { data } = await supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle()
      if (gone || !data) return
      const s = accountState(data as Profile)
      if (s === 'set_password') window.location.replace('/set-password')
      else if (s === 'active') setStep('already')
    })()
    return () => { gone = true }
  }, [step, flow])

  async function use() {
    if (!link || !flow) return
    setStep('working'); setError(null)
    const { error } = link.kind === 'hash'
      ? await supabase.auth.verifyOtp({ token_hash: link.token, type: flow })
      : await supabase.auth.setSession({ access_token: link.access, refresh_token: link.refresh })
    if (!error) { setStep('done'); return }
    // Connection or rate-limit problem: the link is still good, let them retry
    if (isRateLimit(error) || (error.status ?? 0) >= 500 || /fetch|network/i.test(error.message)) {
      setError(authError(error)); setStep('ready'); return
    }
    setStep('expired')
  }

  const t = flow ? TEXT[flow] : null
  return (
    <AuthShell>
      <div className="lg-card">
        <CardLogo/>

        {step === 'checking' && <p className="lg-subtitle lg-center" role="status">Checking your link…</p>}

        {t && (step === 'ready' || step === 'working') && (
          <>
            <h2 className="lg-title">{t.title}</h2>
            <p className="lg-subtitle">{t.body}</p>
            {error && <ErrorBox>{error}</ErrorBox>}
            <button type="button" className="lg-submit" onClick={use} disabled={step === 'working'} aria-busy={step === 'working'}>
              {step === 'working' ? <><span className="lg-spinner" aria-hidden="true"/>Please wait…</> : t.button}
            </button>
          </>
        )}

        {step === 'done' && <p className="lg-subtitle lg-center" role="status">Link accepted. Opening…</p>}

        {step === 'otherBrowser' && (
          <>
            <StatusCard kind="warn" title="Open the link in the same browser">
              {flow === 'invite'
                ? 'This link could not be used in this browser. Ask a Network Admin to resend your invitation.'
                : 'This link has to be opened in the browser where you requested it. Request a new link from this browser instead.'}
            </StatusCard>
            {flow === 'recovery' && <a className="lg-submit" href="/forgot-password">Request a new link</a>}
          </>
        )}

        {step === 'already' && (
          <>
            <StatusCard kind="ok" title="Already set up">Your email is verified and your account is ready.</StatusCard>
            <a className="lg-submit" href="/">Open the dashboard</a>
          </>
        )}

        {step === 'expired' && (
          <>
            <StatusCard kind="err" title="This link has expired">
              The link is not valid: it expired, was already used, or a newer one was sent. {t?.expired}
            </StatusCard>
            {flow === 'recovery'
              ? <a className="lg-submit" href="/forgot-password">Request a new link</a>
              : <a className="lg-submit" href="/login">Go to sign in</a>}
          </>
        )}

        <div className="lg-foot"><Link className="lg-link" href="/login">Back to sign in</Link></div>
      </div>
    </AuthShell>
  )
}
