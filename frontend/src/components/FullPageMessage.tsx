import type { ReactNode } from 'react'
import styles from './FullPageMessage.module.css'

interface Action {
  label: string
  onClick: () => void
  primary?: boolean
}

interface Props {
  title: string
  body?: ReactNode
  actions?: Action[]
}

/** Centered card for loading, error, and "no access" states outside the shell. */
export function FullPageMessage({ title, body, actions = [] }: Props) {
  return (
    <div className={styles.page}>
      <div className={styles.card} role="status" aria-live="polite">
        <p className={styles.brand}>Claimsflow</p>
        <h1 className={styles.title}>{title}</h1>
        {body && <div className={styles.body}>{body}</div>}
        {actions.length > 0 && (
          <div className={styles.actions}>
            {actions.map((a) => (
              <button
                key={a.label}
                type="button"
                className={a.primary ? styles.primary : styles.secondary}
                onClick={a.onClick}
              >
                {a.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
