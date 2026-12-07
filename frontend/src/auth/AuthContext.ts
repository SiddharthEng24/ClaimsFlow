import { createContext } from 'react'
import type { Me } from '../api/types'

export type AuthStatus =
  | 'anonymous' // no token
  | 'loading' // have a token, loading /api/me/
  | 'authenticated' // have a token and the user
  | 'error' // have a token but /api/me/ failed (e.g. server down)

export interface AuthContextValue {
  status: AuthStatus
  token: string | null
  /** The /api/me/ result. `user.role` decides member vs adjuster vs no access. */
  user: Me | null
  /** Set when status is 'error'. */
  error: Error | null
  /** Exchanges credentials for a token, then loads /api/me/. Throws ApiError on failure. */
  login: (username: string, password: string) => Promise<Me>
  /** Forgets the token (the API has no logout endpoint) and clears cached data. */
  logout: () => void
  /** Retry loading /api/me/ after an error. */
  retry: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
