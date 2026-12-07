import type { ReactNode } from 'react'
import styles from './DataTable.module.css'

export interface Column<Row> {
  key: string
  header: string
  render: (row: Row) => ReactNode
  align?: 'left' | 'right'
  /** Adds tabular-nums (money, IDs). */
  numeric?: boolean
}

interface Props<Row> {
  /** Read by screen readers; not shown. */
  caption: string
  columns: Column<Row>[]
  rows: Row[]
  rowKey: (row: Row) => string | number
  /** Number of placeholder rows to show while loading (0 = not loading). */
  loadingRows?: number
}

/**
 * A real <table> inside a horizontal scroll container, so wide tables scroll
 * on phones instead of stretching the page.
 */
export function DataTable<Row>({ caption, columns, rows, rowKey, loadingRows = 0 }: Props<Row>) {
  const cellClass = (c: Column<Row>) =>
    [c.align === 'right' ? styles.right : '', c.numeric ? 'num' : ''].filter(Boolean).join(' ') || undefined

  return (
    <div className={styles.scroll} tabIndex={0} role="region" aria-label={caption}>
      <table className={styles.table}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cellClass(c)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody aria-busy={loadingRows > 0 || undefined}>
          {loadingRows > 0
            ? Array.from({ length: loadingRows }, (_, i) => (
                <tr key={`loading-${i}`} aria-hidden="true">
                  {columns.map((c) => (
                    <td key={c.key} className={cellClass(c)}>
                      <span className={styles.skeleton} />
                    </td>
                  ))}
                </tr>
              ))
            : rows.map((row) => (
                <tr key={rowKey(row)}>
                  {columns.map((c) => (
                    <td key={c.key} className={cellClass(c)}>
                      {c.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  )
}
