import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { queryKeys, useBenefits, useClaims, usePolicies, useProviders } from '../../api/queries'
import type { Claim } from '../../api/types'
import { Button } from '../../components/Button'
import { FilterPills } from '../../components/FilterPills'
import { StatusPill } from '../../components/StatusPill'
import { formatDate } from '../../lib/dates'
import { formatMoney } from '../../lib/money'
import { ReviewPanel, type Decision } from './ReviewPanel'
import { QUEUE_FILTERS, matchesFilter, nextSelection, type QueueFilter } from './review'
import styles from './ReviewQueuePage.module.css'

const FILTER_LABEL: Record<QueueFilter, string> = {
  pending: 'Pending',
  approved: 'Approved',
  all: 'All assigned',
}

const EMPTY: Record<QueueFilter, { title: string; body: string }> = {
  pending: {
    title: 'No pending claims',
    body: 'You’re all caught up. New claims are assigned to you automatically when members file them.',
  },
  approved: { title: 'No approved claims yet', body: 'Claims you approve will be listed here.' },
  all: { title: 'No claims assigned to you', body: 'Claims are assigned automatically when members file them.' },
}

const parseFilter = (raw: string | null): QueueFilter =>
  QUEUE_FILTERS.includes(raw as QueueFilter) ? (raw as QueueFilter) : 'pending'

export function ReviewQueuePage() {
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const claimsQuery = useClaims()
  const policiesQuery = usePolicies()
  const providersQuery = useProviders()
  const benefitsQuery = useBenefits()
  const [notice, setNotice] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const filter = parseFilter(params.get('status'))
  const claims = useMemo(() => claimsQuery.data ?? [], [claimsQuery.data])
  const visible = useMemo(() => claims.filter((c) => matchesFilter(c, filter)), [claims, filter])
  const counts = useMemo(
    () => ({
      pending: claims.filter((c) => c.claimstatus === 'Pending').length,
      approved: claims.filter((c) => c.claimstatus === 'Approved').length,
      all: claims.length,
    }),
    [claims],
  )

  // Selection lives in the URL (?claim=); fall back to the first visible claim.
  const requested = Number(params.get('claim'))
  const selected: Claim | undefined = visible.find((c) => c.claimid === requested) ?? visible[0]

  const providerName = (id: number) =>
    providersQuery.data?.find((p) => p.providerid === id)?.name ?? `Provider ${id}`
  const policyName = (id: number) =>
    policiesQuery.data?.find((p) => p.policyid === id)?.description ?? `Policy ${id}`

  function update(next: { status?: QueueFilter; claim?: number | null }) {
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        if (next.status !== undefined) {
          if (next.status === 'pending') p.delete('status')
          else p.set('status', next.status)
          p.delete('claim')
        }
        if (next.claim !== undefined) {
          if (next.claim === null) p.delete('claim')
          else p.set('claim', String(next.claim))
        }
        return p
      },
      { replace: true },
    )
  }

  function select(id: number) {
    update({ claim: id })
    setNotice(null)
    // Stacked layout: bring the panel into view.
    if (window.matchMedia('(max-width: 900px)').matches) {
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  async function onDecided(d: Decision) {
    const id = d.claim.claimid
    setNotice(
      d.kind === 'approved'
        ? `Claim #${id} approved: ${formatMoney(d.amount ?? '0')} to account ${d.account}.`
        : `Claim #${id} rejected.`,
    )
    // Advance before the refetch so the panel doesn't flash the old claim.
    update({ claim: nextSelection(visible, id) })
    await queryClient.invalidateQueries({ queryKey: queryKeys.claims })
  }

  function onStale() {
    void queryClient.invalidateQueries({ queryKey: queryKeys.claims })
  }

  const pendingText =
    counts.pending === 1 ? '1 pending claim assigned to you' : `${counts.pending} pending claims assigned to you`

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1>Review queue</h1>
          <p className={styles.sub} aria-live="polite">
            {claimsQuery.isPending ? 'Loading your queue…' : claimsQuery.isError ? ' ' : pendingText}
          </p>
        </div>
        <FilterPills
          label="Filter assigned claims"
          value={filter}
          onChange={(status) => {
            update({ status })
            setNotice(null)
          }}
          options={QUEUE_FILTERS.map((v) => ({
            value: v,
            label: FILTER_LABEL[v],
            count: claimsQuery.isSuccess ? counts[v] : undefined,
          }))}
        />
      </header>

      {notice && (
        <div className={styles.notice} role="status">
          <span>{notice}</span>
          <button type="button" className={styles.noticeClose} aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}

      {claimsQuery.isError ? (
        <div className={styles.stateCard} role="alert">
          <p className={styles.stateTitle}>We couldn’t load your queue</p>
          <p className={styles.stateBody}>{claimsQuery.error.message}</p>
          <Button variant="secondary" onClick={() => void claimsQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : claimsQuery.isPending ? (
        <div className={styles.layout} aria-busy="true">
          <div className={styles.list}>
            {[0, 1, 2].map((i) => (
              <div key={i} className={styles.skeletonRow} aria-hidden="true" />
            ))}
          </div>
          <div className={`${styles.panel} ${styles.skeletonPanel}`} aria-hidden="true" />
        </div>
      ) : visible.length === 0 ? (
        <div className={styles.stateCard}>
          <p className={styles.stateTitle}>{EMPTY[filter].title}</p>
          <p className={styles.stateBody}>{EMPTY[filter].body}</p>
        </div>
      ) : (
        <div className={styles.layout}>
          <nav className={styles.list} aria-label={`${FILTER_LABEL[filter]} claims`}>
            <ul>
              {visible.map((c) => {
                const active = c.claimid === selected?.claimid
                return (
                  <li key={c.claimid}>
                    <button
                      type="button"
                      className={active ? `${styles.row} ${styles.rowActive}` : styles.row}
                      aria-current={active ? 'true' : undefined}
                      onClick={() => select(c.claimid)}
                    >
                      <span className={styles.rowTop}>
                        <span className={`num ${styles.rowId}`}>#{c.claimid}</span>
                        <span className={`num ${styles.rowAmount}`}>{formatMoney(c.submittedtotal)}</span>
                      </span>
                      <span className={styles.rowBottom}>
                        <span className={styles.rowName}>{c.claimantname}</span>
                        <span className={styles.rowDate}>{formatDate(c.submissiondate)}</span>
                      </span>
                      {filter !== 'pending' && (
                        <span className={styles.rowStatus}>
                          <StatusPill status={c.claimstatus} />
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </nav>

          <div ref={panelRef} className={styles.panelWrap}>
            {selected && (
              <ReviewPanel
                // Remount once benefits arrive so the coverage prefill sees them.
                key={`${selected.claimid}:${benefitsQuery.isSuccess}`}
                claim={selected}
                providerName={providerName(selected.provider)}
                policyName={policyName(selected.policy)}
                benefits={(benefitsQuery.data ?? []).filter((b) => b.policy === selected.policy)}
                onDecided={(d) => void onDecided(d)}
                onStale={onStale}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}
