'use client'

import { supabase } from '@/lib/supabase'
import AuthShell, { CardLogo, StatusCard } from '@/components/auth/AuthShell'

// Signed in, but the account has no verified email or no profile
export default function NoAccessPage() {
  async function signOut() {
    await supabase.auth.signOut()
    window.location.href = '/login'
  }

  return (
    <AuthShell>
      <div className="lg-card">
        <CardLogo/>
        <StatusCard kind="warn" title="This account can't be used yet">
          Open the newest SecureNet invitation in your email. If you don&apos;t have one, ask a Network Admin to send it.
        </StatusCard>
        <button type="button" className="lg-submit" onClick={signOut}>Sign out</button>
      </div>
    </AuthShell>
  )
}
