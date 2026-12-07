/*
 * Response shapes from the Django API (see the repo-root README.md).
 * Field names are the DB column names, lowercased. Foreign keys are IDs.
 * Money and percentages are STRINGS ("300.00"): never parse them to float.
 * Dates are "YYYY-MM-DD" strings.
 */

export type Role = 'member' | 'adjuster' | null

export type ClaimStatus = 'Pending' | 'Approved' | 'Rejected' | 'Closed'

/** GET /api/me/ */
export interface Me {
  username: string
  role: Role
  enduserid: number | null
  certificateid: number | null
  employeeid: number | null
  fullname: string | null
  email: string | null
}

/** POST /api/auth/token/ */
export interface TokenResponse {
  token: string
}

/** GET /api/next-ids/ */
export interface NextIds {
  claim_id: number
  payment_id: number
}

/** The payout on a member's own claim (see Claim.payout_details). */
export interface PayoutDetails {
  reimbursedamount: string
  percentagereimbursed: string | null
  paymentdate: string | null
}

export interface Claim {
  claimid: number
  submissiondate: string
  servicedate: string
  claimstatus: ClaimStatus
  submittedtotal: string
  claimantname: string
  payout: number | null
  /**
   * Filled in only for the member who owns the claim, once it has a payout.
   * Always null for adjusters (they read /api/payouts/) and for Pending claims.
   */
  payout_details: PayoutDetails | null
  provider: number
  policy: number
  adjuster: number
  policyholder: number
}

export interface Policy {
  policyid: number
  description: string
  effectiveperiod: string
  familycoverage: boolean
  policyholder: number
}

export interface Benefit {
  benefitsid: number
  benefitcoverage: string
  benefittype: string
  policy: number
}

export interface Provider {
  providerid: number
  name: string
  complyagreement: boolean
}

export interface Payout {
  paymentid: number
  reimbursedamount: string
  percentagereimbursed: string
  paymentdate: string
  bank_account: number
}

/** GET /api/claim-documents/{claim_id}/: reference strings, not file URLs. */
export interface ClaimDocument {
  claim: number
  healthcard: string | null
  testresults: string | null
  receipt: string | null
  diagnosisreport: string | null
  prescription: string | null
}

export interface BankAccount {
  accountid: number
  institutionnumber: string
  transfernumber: string
  policyholder: number
}

/**
 * POST /api/claims/file/ body. No adjuster: the API assigns the least-loaded
 * one and rejects the request (400) if you send one.
 */
export interface FileClaimInput {
  claim_id: number
  service_date: string
  submitted_total: string
  claimant_name: string
  policy: number
  provider: number
  receipt?: string
}

/** POST /api/claims/{id}/approve/ body */
export interface ApproveClaimInput {
  payment_id: number
  reimbursed_amount: string
  percentage_reimbursed: string
  bank_account: number
}
