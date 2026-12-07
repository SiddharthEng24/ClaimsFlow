import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { setAuthToken, setUnauthorizedHandler } from '../api/client'
import { authApi } from '../api/endpoints'
import type { Me } from '../api/types'
import { AuthContext, type AuthContextValue, type AuthStatus } from './AuthContext'

const TOKEN_KEY = 'claimsflow.token'

function readStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null // storage blocked (e.g. some private modes)
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    // Not fatal: the session just won't survive a reload.
  }
}

const meQueryKey =(token: string | null) => ['me', token] as const

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()

  const [token, setToken] = useState<string | null>(() => {
    const stored = readStoredToken()
    setAuthToken(stored) // before any child query runs
    return stored
  })

  const applyToken = useCallback((next: string | null) => {
    setAuthToken(next)
    writeStoredToken(next)
    setToken(next)
  }, [])

  const logout = useCallback(() => {
    applyToken(null)
    queryClient.clear()
  }, [applyToken, queryClient])

  // Any 401 on a request that carried our token means it is no longer valid.
  useEffect(() => {
    setUnauthorizedHandler(logout)
    return () => setUnauthorizedHandler(null)
  }, [logout])

  // Another tab logged in or out.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== TOKEN_KEY) return
      setAuthToken(e.newValue)
      setToken(e.newValue)
      if (!e.newValue) queryClient.clear()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [queryClient])

  const meQuery = useQuery({
    queryKey: meQueryKey(token),
    queryFn: authApi.me,
    enabled: token !== null,
    staleTime: Infinity,
  })

  const login = useCallback(
    async (username: string, password: string): Promise<Me> => {
      const { token: newToken } = await authApi.login(username, password)
      setAuthToken(newToken)
      try {
        const me = await queryClient.fetchQuery({
          queryKey: meQueryKey(newToken),
          queryFn: authApi.me,
          staleTime: Infinity,
        })
        applyToken(newToken)
        return me
      } catch (err) {
        setAuthToken(token) // restore whatever was there before
        throw err
      }
    },
    [applyToken, queryClient, token],
  )

  let status: AuthStatus
  if (token === null) status = 'anonymous'
  else if (meQuery.data) status = 'authenticated'
  else if (meQuery.isError) status = 'error'
  else status = 'loading'

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      token,
      user: meQuery.data ?? null,
      error: meQuery.error ?? null,
      login,
      logout,
      retry: () => void meQuery.refetch(),
    }),
    [status, token, meQuery, login, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
