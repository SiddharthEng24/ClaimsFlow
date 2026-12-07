/*
 * TanStack Query hooks. Query keys live here so screens share one cache entry
 * per resource (e.g. the providers list loads once for every screen).
 */
import { useQuery } from '@tanstack/react-query'
import { claimsApi, referenceApi } from './endpoints'

export const queryKeys = {
  claims: ['claims'] as const,
  policies: ['policies'] as const,
  providers: ['providers'] as const,
  benefits: ['benefits'] as const,
}

/** GET /api/claims/: a member gets their own claims, an adjuster the claims assigned to them. */
export function useClaims() {
  return useQuery({ queryKey: queryKeys.claims, queryFn: claimsApi.list })
}

// Reference lists change rarely; keep them for the session.
const REFERENCE = { staleTime: 10 * 60_000 }

export function usePolicies() {
  return useQuery({ queryKey: queryKeys.policies, queryFn: referenceApi.policies, ...REFERENCE })
}

export function useProviders() {
  return useQuery({ queryKey: queryKeys.providers, queryFn: referenceApi.providers, ...REFERENCE })
}

export function useBenefits() {
  return useQuery({ queryKey: queryKeys.benefits, queryFn: referenceApi.benefits, ...REFERENCE })
}
