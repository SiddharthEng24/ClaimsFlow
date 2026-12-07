import { useNavigate } from 'react-router-dom'
import { FullPageMessage } from '../components/FullPageMessage'

export function NotFoundPage() {
  const navigate = useNavigate()
  return (
    <FullPageMessage
      title="Page not found"
      body="That address doesn't match any page in Claimsflow."
      actions={[{ label: 'Go to my home', onClick: () => navigate('/', { replace: true }), primary: true }]}
    />
  )
}
