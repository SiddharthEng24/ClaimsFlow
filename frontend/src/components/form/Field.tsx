import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import styles from './Field.module.css'
import { errorId, hintId } from './fieldAria'

interface FieldProps {
  id: string
  label: string
  /** Short help under the control. */
  hint?: ReactNode
  /** Inline error; replaces nothing, shown under the hint. */
  error?: string | null
  optional?: boolean
  children: ReactNode
}

/**
 * Label + control + hint + inline error. The control itself (Input, Select,
 * MoneyInput) gets the matching aria attributes from `describedBy()` in
 * fieldAria.ts.
 */
export function Field({ id, label, hint, error, optional = false, children }: FieldProps) {
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={`label ${styles.label}`}>
        {label}
        {optional && <span className={styles.optional}>Optional</span>}
      </label>
      {children}
      {hint && !error && (
        <p id={hintId(id)} className={styles.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId(id)} className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={[styles.control, className].filter(Boolean).join(' ')} {...rest} />
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={[styles.control, styles.select, className].filter(Boolean).join(' ')} {...rest}>
      {children}
    </select>
  )
}

/** Text input with a "$" prefix. Keeps the value as a string. */
export function MoneyInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <div className={styles.money}>
      <span className={styles.prefix} aria-hidden="true">
        $
      </span>
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        className={`${styles.control} ${styles.moneyControl} num`}
        {...props}
      />
    </div>
  )
}
