import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { usePolicies, useProviders, useClaims } from '../../api/queries'
import type { Claim } from '../../api/types'
import { useAuth } from '../../auth/useAuth'
import { Button, LinkButton } from '../../components/Button'
import { DataTable, type Column } from '../../components/DataTable'
import { FilterPills } from '../../components/FilterPills'
import { StatTile } from '../../components/StatTile'
import { StatusPill } from '../../components/StatusPill'
import { formatDate, greeting, yearOf } from '../../lib/dates'
import { formatMoney, sumMoney } from '../../lib/money'
import { paths } from '../../routes/paths'
import styles from './MyClaimsPage.module.css'

type StatusFilter = 'all' | 'pending' | 'approved'

const FILTER_STATUS: Record<Exclude<StatusFilter, 'all'>, Claim['claimstatus']> = {
  pending: 'Pending',
  approved: 'Approved',
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function parseFilter(raw: string | null): StatusFilter {
  return raw === 'pending' || raw === 'approved' ? raw : 'all'
}

export function MyClaimsPage() {
  const { user } = useAuth()
  const claimsQuery = useClaims()
  const policiesQuery = usePolicies()
  const providersQuery = useProviders()

  // Filter lives in the URL (?status=pending) so a reload keeps it.
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = parseFilter(searchParams.get('status'))
  const setFilter = (next: StatusFilter) =>
    setSearchParams(next === 'all' ? {} : { status: next }, { replace: true })

  // "Claim #8004 submitted" after filing. Taken from the navigation state once,
  // then cleared from history so a reload doesn't show it again.
  const location = useLocation()
  const navigate = useNavigate()
  const [filedClaimId, setFiledClaimId] = useState<number | null>(
    () => (location.state as { filedClaimId?: number } | null)?.filedClaimId ?? null,
  )
  useEffect(() => {
    if ((location.state as { filedClaimId?: number } | null)?.filedClaimId) {
      navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null })
    }
  }, [location, navigate])

  const firstName = user?.fullname?.split(' ')[0] ?? user?.username ?? ''
  // Read the clock once per visit, not on every render.
  const [now] = useState(() => new Date())
  const thisYear = now.getFullYear()

  // Newest first.
  const claims = useMemo(
    () =>
      [...(claimsQuery.data ?? [])].sort(
        (a, b) => b.submissiondate.localeCompare(a.submissiondate) || b.claimid - a.claimid,
      ),
    [claimsQuery.data],
  )

  // ID -> name maps. If a reference list fails, cells fall back to the ID.
  const providerName = useMemo(() => {
    const m = new Map(providersQuery.data?.map((p) => [p.providerid, p.name]))
    return (id: number) => m.get(id) ?? `Provider ${id}`
  }, [providersQuery.data])
  const policyName = useMemo(() => {
    const m = new Map(policiesQuery.data?.map((p) => [p.policyid, p.description]))
    return (id: number) => m.get(id) ?? `Policy ${id}`
  }, [policiesQuery.data])

  const stats = useMemo(() => {
    const filedThisYear = claims.filter((c) => yearOf(c.submissiondate) === thisYear)
    // Reimbursed this year = approved claims whose payout was paid this year
    // (falling back to the submission year if the payout has no date).
    const reimbursedThisYear = claims.filter(
      (c) =>
        c.claimstatus === 'Approved' &&
        c.payout_details !== null &&
        yearOf(c.payout_details.paymentdate ?? c.submissiondate) === thisYear,
    )
    const pending = claims.filter((c) => c.claimstatus === 'Pending')
    return {
      filedThisYear: filedThisYear.length,
      reimbursedClaims: reimbursedThisYear.length,
      reimbursedTotal: sumMoney(reimbursedThisYear.map((c) => c.payout_details!.reimbursedamount)),
      reimbursedOn: sumMoney(reimbursedThisYear.map((c) => c.submittedtotal)),
      pending: pending.length,
      pendingTotal: sumMoney(pending.map((c) => c.submittedtotal)),
    }
  }, [claims, thisYear])

  const counts = {
    all: claims.length,
    pending: claims.filter((c) => c.claimstatus === 'Pending').length,
    approved: claims.filter((c) => c.claimstatus === 'Approved').length,
  }
  const visible = filter === 'all' ? claims : claims.filter((c) => c.claimstatus === FILTER_STATUS[filter])

  const columns: Column<Claim>[] = [
    {
      key: 'claim',
      header: 'Claim',
      render: (c) => (
        <div className={styles.claimCell}>
          <span className={`${styles.claimId} num`}>#{c.claimid}</span>
          <span className={styles.claimSub}>
            {policyName(c.policy)}
            {user?.fullname && c.claimantname !== user.fullname && <> · for {c.claimantname}</>}
          </span>
        </div>
      ),
    },
    { key: 'service', header: 'Service date', numeric: true, render: (c) => formatDate(c.servicedate) },
    { key: 'provider', header: 'Provider', render: (c) => providerName(c.provider) },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      numeric: true,
      render: (c) => (
        <div className={styles.amountCell}>
          <span className={styles.amount}>{formatMoney(c.submittedtotal)}</span>
          {c.payout_details && (
            <span className={styles.reimbursed}>
              {formatMoney(c.payout_details.reimbursedamount)} reimbursed
            </span>
          )}
        </div>
      ),
    },
    { key: 'status', header: 'Status', render: (c) => <StatusPill status={c.claimstatus} /> },
  ]

  const loading = claimsQuery.isPending
  const hasClaims = claims.length > 0

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.greeting}>
            {greeting(now)}
            {firstName && `, ${firstName}`}
          </p>
          <h1>My claims</h1>
        </div>
        <LinkButton to={paths.member.fileClaim}>
          <span aria-hidden="true">+</span> File a claim
        </LinkButton>
      </header>

      {filedClaimId !== null && (
        <div className={styles.banner} role="status">
          <p>
            <strong>Claim #{filedClaimId} submitted.</strong> It’s pending review by an adjuster.
          </p>
          <button
            type="button"
            className={styles.bannerClose}
            aria-label="Dismiss"
            onClick={() => setFiledClaimId(null)}
          >
            ×
          </button>
        </div>
      )}

      <section className={styles.tiles} aria-label="Summary">
        <StatTile
          label="Reimbursed this year"
          loading={loading}
          value={formatMoney(stats.reimbursedTotal)}
          caption={
            stats.reimbursedClaims > 0
              ? `On ${formatMoney(stats.reimbursedOn)} submitted · ${plural(stats.reimbursedClaims, 'claim')}`
              : 'No payouts yet this year'
          }
        />
        <StatTile
          label="Claims filed"
          loading={loading}
          value={stats.filedThisYear}
          caption={`In ${thisYear}`}
        />
        <StatTile
          label="Awaiting review"
          loading={loading}
          value={stats.pending}
          caption={stats.pending > 0 ? `${formatMoney(stats.pendingTotal)} submitted` : 'Nothing pending'}
        />
      </section>

      <section className={styles.panel} aria-labelledby="claims-heading">
        <div className={styles.panelHeader}>
          <h2 id="claims-heading">Claims</h2>
          {hasClaims && (
            <FilterPills<StatusFilter>
              label="Filter claims by status"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'All', count: counts.all },
                { value: 'pending', label: 'Pending', count: counts.pending },
                { value: 'approved', label: 'Approved', count: counts.approved },
              ]}
            />
          )}
        </div>

        {claimsQuery.isError ? (
          <div className={styles.state} role="alert">
            <p className={styles.stateTitle}>We couldn't load your claims</p>
            <p className={styles.stateBody}>{claimsQuery.error.message}</p>
            <Button variant="secondary" onClick={() => void claimsQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : loading ? (
          <DataTable caption="Your claims" columns={columns} rows={[]} rowKey={(c) => c.claimid} loadingRows={3} />
        ) : !hasClaims ? (
          <div className={styles.state}>
            <p className={styles.stateTitle}>No claims yet</p>
            <p className={styles.stateBody}>
              When you file a claim for a visit or prescription, it shows up here with its status.
            </p>
            <LinkButton to={paths.member.fileClaim}>File your first claim</LinkButton>
          </div>
        ) : visible.length === 0 ? (
          <div className={styles.state}>
            <p className={styles.stateTitle}>No {filter} claims</p>
            <p className={styles.stateBody}>
              {filter === 'pending'
                ? 'Everything you’ve filed has been reviewed.'
                : 'None of your claims have been approved yet.'}
            </p>
            <Button variant="secondary" onClick={() => setFilter('all')}>
              Show all claims
            </Button>
          </div>
        ) : (
          <>
            <DataTable caption="Your claims" columns={columns} rows={visible} rowKey={(c) => c.claimid} />
            <p className={styles.footnote}>
              Showing {plural(visible.length, 'claim')}
              {filter !== 'all' && ` of ${counts.all}`}
            </p>
          </>
        )}
      </section>
    </div>
  )
}
