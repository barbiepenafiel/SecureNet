'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { isUnavailable } from '@/lib/session-cache'
import { can as canRole, type Permission, type Profile } from '@/lib/roles'

interface AuthState {
  profile: Profile | null
  loading: boolean
  can: (perm: Permission) => boolean
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState>({
  profile: null,
  loading: true,
  can: () => false,
  signOut: async () => {},
})

export function useAuth() {
  return useContext(AuthContext)
}

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | null = null
    let stopped = false
    async function load() {
      if (retry) { clearTimeout(retry); retry = null }
      const { data: { user }, error: uErr } = await supabase.auth.getUser()
      if (stopped) return
      // No answer is not "signed out": keep what is shown and ask again
      if (isUnavailable(uErr)) { retry = setTimeout(load, 5_000); return }
      if (!user) { setProfile(null); setLoading(false); return }
      const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle()
      if (stopped) return
      if (error) { retry = setTimeout(load, 5_000); return }
      setProfile((data as Profile) ?? null)
      setLoading(false)
    }
    load()
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') load()
    })
    return () => { stopped = true; if (retry) clearTimeout(retry); sub.subscription.unsubscribe() }
  }, [])

  async function signOut() {
    await supabase.removeAllChannels().catch(() => {})
    setProfile(null)
    await supabase.auth.signOut()
    window.location.href = '/login'
  }

  return (
    <AuthContext.Provider value={{
      profile,
      loading,
      can: (perm) => canRole(profile?.role, perm),
      signOut,
    }}>
      {children}
    </AuthContext.Provider>
  )
}
