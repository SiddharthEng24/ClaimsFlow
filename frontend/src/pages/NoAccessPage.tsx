import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { FullPageMessage } from '../components/FullPageMessage'
import { homePathFor } from '../routes/paths'

/** A valid login that isn't linked to a policyholder or an adjuster (role null). */
export function NoAccessPage() {
  const { user, logout } = useAuth()

  // Users with a role don't belong here.
  if (user?.role) return <Navigate to={homePathFor(user.role)} replace />

  return (
    <FullPageMessage
      title="No access to Claimsflow"
      body={
        <>
          You're signed in as <strong>{user?.username}</strong>, but this account isn't
          linked to a member or an adjuster. Ask an administrator to link it.
        </>
      }
      actions={[{ label: 'Log out', onClick: logout, primary: true }]}
    />
  )
}
