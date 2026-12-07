import type { Role } from '../api/types'

export const paths = {
  login: '/login',
  noAccess: '/no-access',
  member: {
    claims: '/member/claims',
    fileClaim: '/member/claims/new',
  },
  adjuster: {
    queue: '/adjuster/queue',
  },
} as const

/** Where each role lands after login. */
export function homePathFor(role: Role): string {
  switch (role) {
    case 'member':
      return paths.member.claims
    case 'adjuster':
      return paths.adjuster.queue
    default:
      return paths.noAccess
  }
}
