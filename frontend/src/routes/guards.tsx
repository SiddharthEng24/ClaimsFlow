import { Navigate, Outlet, useLocation } from 'react-router-dom'
import type { Role } from '../api/types'
import { useAuth } from '../auth/useAuth'
import { FullPageMessage } from '../components/FullPageMessage'
import { homePathFor, paths } from './paths'

/** Anything under this needs a token and a loaded /api/me/. */
export function RequireAuth() {
  const { status, error, retry, logout } = useAuth()
  const location = useLocation()

  if (status === 'anonymous') {
    return <Navigate to={paths.login} replace state={{ from: location.pathname }} />
  }
  if (status === 'loading') {
    return <FullPageMessage title="Loading your account…" />
  }
  if (status === 'error') {
    return (
      <FullPageMessage
        title="We couldn't load your account"
        body={error?.message ?? 'Something went wrong.'}
        actions={[
          { label: 'Try again', onClick: retry, primary: true },
          { label: 'Log out', onClick: logout },
        ]}
      />
    )
  }
  return <Outlet />
}

/** Only lets one role through; sends everyone else to their own home. */
export function RequireRole({ role }: { role: Exclude<Role, null> }) {
  const { user } = useAuth()
  const userRole = user?.role ?? null
  if (userRole !== role) return <Navigate to={homePathFor(userRole)} replace />
  return <Outlet />
}

/** "/" and anything role-neutral: go to the user's home. */
export function RoleHome() {
  const { user } = useAuth()
  return <Navigate to={homePathFor(user?.role ?? null)} replace />
}
