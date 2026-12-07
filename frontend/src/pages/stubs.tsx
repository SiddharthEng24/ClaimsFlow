import { PageStub } from './PageStub'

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
