import { StatusPill } from '../components/StatusPill'
import { PageStub } from './PageStub'

export function MyClaimsPage() {
  return (
    <PageStub title="My claims" description="Your submitted claims and their status.">
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        <StatusPill status="Pending" />
        <StatusPill status="Approved" />
        <StatusPill status="Rejected" />
        <StatusPill status="Closed" />
      </div>
    </PageStub>
  )
}

export function FileClaimPage() {
  return <PageStub title="File a claim" description="Submit a new reimbursement claim." />
}

export function ReviewQueuePage() {
  return (
    <PageStub
      title="Review queue"
      description="Claims assigned to you for review, approval or rejection."
    />
  )
}
