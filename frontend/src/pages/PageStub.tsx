import type { ReactNode } from 'react'
import styles from './PageStub.module.css'

interface Props {
  title: string
  description: string
  children?: ReactNode
}

/** Placeholder for a screen that hasn't been built yet. */
export function PageStub({ title, description, children }: Props) {
  return (
    <section className={styles.stub}>
      <h1>{title}</h1>
      <p className={styles.description}>{description}</p>
      <div className={styles.panel}>
        <p className="label">Coming next</p>
        <p className={styles.note}>This screen is a stub. The app shell, routing and auth are in place.</p>
        {children}
      </div>
    </section>
  )
}
