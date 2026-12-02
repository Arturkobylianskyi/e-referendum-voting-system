import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  clearStoredSession,
  getRefreshDelayMs,
  hasUserRole,
  isTokenExpired,
  loadStoredSession,
  logoutFromKeycloak,
  refreshSession,
  startLogin,
} from './auth.js'
import { AuthContext } from './useAuth.js'

const MAX_TIMEOUT_MS = 2_147_483_647

function getInitialAuthState() {
  const session = loadStoredSession()
  const needsInitialRefresh = Boolean(
    session && isTokenExpired(session.user.exp, 30) && session.refreshToken,
  )
  return { session, isLoading: needsInitialRefresh }
}

export default function AuthProvider({ children }) {
  const [{ session, isLoading }, setAuthState] = useState(getInitialAuthState)

  const sessionRef = useRef(session)
  useEffect(() => {
    sessionRef.current = session
  }, [session])

  // Refresh expiring tokens automatically or clear session upon expiry
  useEffect(() => {
    if (!session) return undefined

    let cancelled = false
    const rawDelayMs = session.refreshToken
      ? getRefreshDelayMs(session.user.exp)
      : Math.max(0, session.user.exp * 1000 - Date.now())
    const delayMs = Math.min(rawDelayMs, MAX_TIMEOUT_MS)

    const timerId = window.setTimeout(async () => {
      if (session.refreshToken) {
        const next = await refreshSession(session.refreshToken)
        if (!cancelled) {
          setAuthState({ session: next, isLoading: false })
        }
      } else {
        clearStoredSession()
        if (!cancelled) {
          setAuthState({ session: null, isLoading: false })
        }
      }
    }, delayMs)

    return () => {
      cancelled = true
      window.clearTimeout(timerId)
    }
  }, [session])

  const completeLogin = useCallback((nextSession) => {
    setAuthState({ session: nextSession, isLoading: false })
  }, [])

  const login = useCallback((returnTo) => {
    const target =
      returnTo ??
      `${window.location.pathname}${window.location.search}${window.location.hash}`
    return startLogin(target)
  }, [])

  const logout = useCallback(() => {
    const idToken = sessionRef.current?.idToken || null
    setAuthState({ session: null, isLoading: false })
    logoutFromKeycloak(idToken)
  }, [])

  const getValidAccessToken = useCallback(async () => {
    const current = sessionRef.current
    if (!current) return null
    if (!isTokenExpired(current.user.exp, 15)) {
      return current.accessToken
    }
    if (!current.refreshToken) {
      clearStoredSession()
      setAuthState({ session: null, isLoading: false })
      return null
    }
    const refreshed = await refreshSession(current.refreshToken)
    setAuthState({ session: refreshed, isLoading: false })
    return refreshed?.accessToken || null
  }, [])

  const user = isLoading ? null : (session?.user ?? null)
  const accessToken = user ? session.accessToken : null

  const hasRole = useCallback((role) => hasUserRole(user, role), [user])

  const value = useMemo(
    () => ({
      user,
      accessToken,
      isAuthenticated: Boolean(user),
      isLoading,
      hasRole,
      login,
      logout,
      completeLogin,
      getValidAccessToken,
    }),
    [
      user,
      accessToken,
      isLoading,
      hasRole,
      login,
      logout,
      completeLogin,
      getValidAccessToken,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
