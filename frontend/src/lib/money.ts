/*
 * Money helpers. The API sends amounts as decimal strings ("300.00"); we never
 * turn them into floats. Display keeps the API's digits. Sums are done in
 * integer cents parsed straight from the string.
 */

const MONEY_RE = /^(-)?(\d+)(?:\.(\d{1,2}))?$/

/** "300.00" -> 30000. Returns null for anything that isn't a plain decimal. */
export function toCents(amount: string): number | null {
  const m = MONEY_RE.exec(amount.trim())
  if (!m) return null
  const [, sign, whole, frac = ''] = m
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'))
  return sign ? -cents : cents
}

/** 30000 -> "300.00" */
export function centsToString(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** Exact sum of decimal strings, returned as a decimal string. Skips malformed values. */
export function sumMoney(amounts: string[]): string {
  return centsToString(amounts.reduce((acc, a) => acc + (toCents(a) ?? 0), 0))
}

/** "1234.50" -> "$1,234.50". Keeps the digits as given; only adds "$" and separators. */
export function formatMoney(amount: string): string {
  const m = MONEY_RE.exec(amount.trim())
  if (!m) return amount
  const [, sign, whole, frac] = m
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${sign ? '-' : ''}$${grouped}${frac !== undefined ? `.${frac.padEnd(2, '0')}` : '.00'}`
}
