import type { ReactNode } from 'react'
import styles from './StatTile.module.css'

interface Props {
  label: string
  value: ReactNode
  /** Small line under the value. */
  caption?: ReactNode
  /** Shows a placeholder bar instead of the value. */
  loading?: boolean
}

export function StatTile({ label, value, caption, loading = false }: Props) {
  return (
    <div className={styles.tile}>
      <p className="label">{label}</p>
      {loading ? (
        <span className={styles.skeleton} aria-label="Loading" />
      ) : (
        <p className={`${styles.value} num`}>{value}</p>
      )}
      {caption && !loading && <p className={styles.caption}>{caption}</p>}
    </div>
  )
}
