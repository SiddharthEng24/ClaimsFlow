import styles from './FilterPills.module.css'

export interface FilterOption<V extends string> {
  value: V
  label: string
  count?: number
}

interface Props<V extends string> {
  /** Accessible name for the group, e.g. "Filter claims by status". */
  label: string
  options: FilterOption<V>[]
  value: V
  onChange: (value: V) => void
}

/** Row of toggle pills; exactly one is pressed. */
export function FilterPills<V extends string>({ label, options, value, onChange }: Props<V>) {
  return (
    <div className={styles.group} role="group" aria-label={label}>
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            className={active ? `${styles.pill} ${styles.active}` : styles.pill}
            aria-pressed={active}
            onClick={() => onChange(o.value)}
          >
            {o.label}
            {o.count !== undefined && <span className={`${styles.count} num`}>{o.count}</span>}
          </button>
        )
      })}
    </div>
  )
}
