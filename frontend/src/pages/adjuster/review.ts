/*
 * Non-UI helpers for the review queue: payout math in integer units, and the
 * approve call with a fresh payment ID.
 */
import { isApiError } from '../../api/client'
import { claimsApi, referenceApi } from '../../api/endpoints'
import type { ApproveClaimInput, Claim } from '../../api/types'
import { toCents } from '../../lib/money'

export type QueueFilter = 'pending' | 'approved' | 'all'

export const QUEUE_FILTERS: readonly QueueFilter[] = ['pending', 'approved', 'all']

export function matchesFilter(claim: Claim, filter: QueueFilter): boolean {
  if (filter === 'pending') return claim.claimstatus === 'Pending'
  if (filter === 'approved') return claim.claimstatus === 'Approved'
  return true
}

/** "$1,234.5" -> "1234.5"; "90 %" -> "90". Leaves anything else for validation. */
export const cleanNumber = (raw: string) => raw.trim().replace(/[$,%\s]/g, '')

/**
 * Reimbursement for `percent` of `submitted`, both decimal strings, rounded to
 * the cent. Percent is read in hundredths (toCents works for "90.00" too), so
 * the only division is the final one: 9000¢ × 9000 / 10000 = 8100¢.
 * Returns null if either input isn't a plain decimal.
 */
export function reimbursementCents(submitted: string, percent: string): number | null {
  const s = toCents(submitted)
  const p = toCents(cleanNumber(percent))
  if (s === null || p === null) return null
  return Math.round((s * p) / 10_000)
}

/**
 * Approve with a fresh payment ID. The ID is MAX+1, so another adjuster
 * approving at the same moment can take it first (409 duplicate_key): then
 * fetch a new one and retry once.
 */
export async function approveWithFreshId(
  claimId: number,
  input: Omit<ApproveClaimInput, 'payment_id'>,
): Promise<Claim> {
  const attempt = async () => {
    const { payment_id } = await referenceApi.nextIds()
    return claimsApi.approve(claimId, { ...input, payment_id })
  }
  try {
    return await attempt()
  } catch (err) {
    if (isApiError(err) && err.code === 'duplicate_key') return attempt()
    throw err
  }
}

/**
 * Which claim to select once `doneId` leaves the list: the one after it, or
 * the one before it if it was last, or null if the list is now empty.
 */
export function nextSelection(list: Claim[], doneId: number): number | null {
  const i = list.findIndex((c) => c.claimid === doneId)
  if (i === -1) return list[0]?.claimid ?? null
  const rest = list.filter((c) => c.claimid !== doneId)
  return (rest[i] ?? rest[i - 1])?.claimid ?? null
}
