import { paths } from '../../routes/paths'
import { AppShell } from './AppShell'

export function MemberLayout() {
  return (
    <AppShell
      variant="light"
      areaLabel="Member"
      nav={[
        { to: paths.member.claims, label: 'My claims', end: true },
        { to: paths.member.fileClaim, label: 'File a claim' },
      ]}
    />
  )
}

export function AdjusterLayout() {
  return (
    <AppShell
      variant="dark"
      areaLabel="Adjuster"
      nav={[{ to: paths.adjuster.queue, label: 'Review queue' }]}
    />
  )
}
