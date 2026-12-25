import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { TOKEN_KEY, UNAUTHORIZED_EVENT, authApi, invitesApi, tokenStore, type SignupInput } from './api'
import { reloadApp, sessionKey } from './session'
import { ROLE_RANK, type Role, type User } from './types'

interface AuthState {
  user: User | null
  isLoading: boolean
  /** Resolves to null when signed in, or to the temporary token when a two-factor code is still needed. */
  login: (email: string, password: string) => Promise<{ mfaToken: string } | null>
  /** Second step of a two-factor sign-in: an authenticator code or a backup code. */
  loginWithCode: (mfaToken: string, code: string) => Promise<void>
  signup: (input: SignupInput) => Promise<void>
  /** Creates the account behind an invite link and signs in. */
  acceptInvite: (token: string, input: { full_name: string; password: string }) => Promise<void>
  logout: () => Promise<void>
  /** True when the signed-in user's role is `role` or higher. */
  /** Pass a permission ("leads.delete") to ask what someone may do; a role name only ranks them. */
  can: (permissionOrRole: string) => boolean
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [hasToken, setHasToken] = useState(() => !!tokenStore.get())

  const { data: user = null, isLoading } = useQuery({
    queryKey: ['me'],
    queryFn: authApi.me,
    enabled: hasToken,
    retry: false,
    staleTime: 5 * 60_000,
  })

  const clearSession = useCallback(() => {
    tokenStore.clear()
    setHasToken(false)
    queryClient.clear()
  }, [queryClient])

  // The API client fires this when any request comes back 401 (expired/invalid token).
  useEffect(() => {
    window.addEventListener(UNAUTHORIZED_EVENT, clearSession)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, clearSession)
  }, [clearSession])

  // Another tab switched company (or account). This tab still shows the old one, and its next save would go to
  // the new one, so start again with what the token now says.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === TOKEN_KEY && e.oldValue && e.newValue && sessionKey(e.oldValue) !== sessionKey(e.newValue)) reloadApp()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const value = useMemo<AuthState>(
    () => ({
      user,
      isLoading: hasToken && isLoading,
      login: async (email, password) => {
        const res = await authApi.login(email, password)
        if (res.mfa_required && res.mfa_token) return { mfaToken: res.mfa_token }
        if (!res.access_token) throw new Error('Sign-in failed')
        tokenStore.set(res.access_token)
        setHasToken(true)
        await queryClient.invalidateQueries({ queryKey: ['me'] })
        return null
      },
      loginWithCode: async (mfaToken, code) => {
        const { access_token } = await authApi.loginWithCode(mfaToken, code)
        tokenStore.set(access_token)
        setHasToken(true)
        await queryClient.invalidateQueries({ queryKey: ['me'] })
      },
      signup: async (input) => {
        const { access_token } = await authApi.signup(input)
        tokenStore.set(access_token)
        setHasToken(true)
        await queryClient.invalidateQueries({ queryKey: ['me'] })
      },
      acceptInvite: async (token, input) => {
        const { access_token } = await invitesApi.accept(token, input)
        tokenStore.set(access_token)
        setHasToken(true)
        await queryClient.invalidateQueries({ queryKey: ['me'] })
      },
      logout: async () => {
        try {
          await authApi.logout()
        } catch {
          /* even if the server can't be reached, sign out locally */
        }
        clearSession()
      },
      can: (what) => {
        if (!user) return false
        if (what in ROLE_RANK) return ROLE_RANK[user.role] >= ROLE_RANK[what as Role] // a role: "at least manager"
        return user.role === 'owner' || user.permissions.includes(what) // a permission: "may delete leads"
      },
    }),
    [user, hasToken, isLoading, queryClient, clearSession],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}