/*
 * Date helpers for the API's "YYYY-MM-DD" strings. Parsed by hand so a date
 * never shifts a day because of the browser's time zone.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/** "2026-03-01" -> "Mar 1, 2026". Anything else is returned unchanged. */
export function formatDate(iso: string): string {
  const m = DATE_RE.exec(iso)
  if (!m) return iso
  const [, y, mo, d] = m
  return `${MONTHS[Number(mo) - 1]} ${Number(d)}, ${y}`
}

/** The year of a "YYYY-MM-DD" string, or null. */
export function yearOf(iso: string): number | null {
  const m = DATE_RE.exec(iso)
  return m ? Number(m[1]) : null
}

/** "Good morning" / "Good afternoon" / "Good evening" for the local time. */
export function greeting(now: Date = new Date()): string {
  const h = now.getHours()
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}
