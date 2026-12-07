/*
 * One typed function per API endpoint the app uses. Paths and bodies follow
 * the repo-root README.md exactly.
 */
import { api } from './client'
import type {
  ApproveClaimInput,
  BankAccount,
  Benefit,
  Claim,
  ClaimDocument,
  FileClaimInput,
  Me,
  NextIds,
  Payout,
  Policy,
  Provider,
  TokenResponse,
} from './types'

export const authApi = {
  login: (username: string, password: string) =>
    api.post<TokenResponse>('/api/auth/token/', { username, password }, { anonymous: true }),
  me: () => api.get<Me>('/api/me/'),
}

export const claimsApi = {
  list: () => api.get<Claim[]>('/api/claims/'),
  get: (id: number) => api.get<Claim>(`/api/claims/${id}/`),
  file: (input: FileClaimInput) => api.post<Claim>('/api/claims/file/', input),
  approve: (id: number, input: ApproveClaimInput) =>
    api.post<Claim>(`/api/claims/${id}/approve/`, input),
  reject: (id: number) => api.post<Claim>(`/api/claims/${id}/reject/`),
}

export const referenceApi = {
  nextIds: () => api.get<NextIds>('/api/next-ids/'),
  policies: () => api.get<Policy[]>('/api/policies/'),
  providers: () => api.get<Provider[]>('/api/providers/'),
  benefits: () => api.get<Benefit[]>('/api/benefits/'),
  bankAccountsForClaim: (claimId: number) =>
    api.get<BankAccount[]>('/api/bank-accounts/', { params: { claim: claimId } }),
  /** Adjuster only. 404 when the claim has no document row. */
  claimDocument: (claimId: number) => api.get<ClaimDocument>(`/api/claim-documents/${claimId}/`),
  /** Adjuster only. */
  payout: (paymentId: number) => api.get<Payout>(`/api/payouts/${paymentId}/`),
}
