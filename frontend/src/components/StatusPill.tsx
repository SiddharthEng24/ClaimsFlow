import type { ClaimStatus } from '../api/types'
import styles from './StatusPill.module.css'

type Tone = 'pending' | 'approved' | 'rejected' | 'neutral'

const TONE_BY_STATUS: Record<ClaimStatus, Tone> = {
  Pending: 'pending',
  Approved: 'approved',
  Rejected: 'rejected',
  Closed: 'neutral',
}

interface Props {
  /** A claim status from the API. Unknown values render in the neutral tone. */
  status: ClaimStatus | (string & {})
  /** Override the visible text (the status is still the color source). */
  label?: string
}

export function StatusPill({ status, label }: Props) {
  const tone: Tone = TONE_BY_STATUS[status as ClaimStatus] ?? 'neutral'
  return <span className={`${styles.pill} ${styles[tone]}`}>{label ?? status}</span>
}
