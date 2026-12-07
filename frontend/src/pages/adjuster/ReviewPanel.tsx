import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { isApiError, type ApiError } from '../../api/client'
import { claimsApi, referenceApi } from '../../api/endpoints'
import type { BankAccount, Benefit, Claim } from '../../api/types'
import { Button } from '../../components/Button'
import { Field, Input, MoneyInput, Select } from '../../components/form/Field'
import { describedBy } from '../../components/form/fieldAria'
import { StatusPill } from '../../components/StatusPill'
import { formatDate } from '../../lib/dates'
import { centsToString, formatMoney, toCents } from '../../lib/money'
import { approveWithFreshId, cleanNumber, reimbursementCents } from './review'
import styles from './ReviewQueuePage.module.css'

type FieldName = 'reimburse' | 'coverage' | 'payTo'
type Errors = Partial<Record<FieldName, string>>

const API_FIELD: Record<string, FieldName> = {
  reimbursed_amount: 'reimburse',
  percentage_reimbursed: 'coverage',
  bank_account: 'payTo',
}

const MONEY_RE = /^\d+(\.\d{1,2})?$/

export type Decision = { kind: 'approved' | 'rejected'; claim: Claim; amount?: string; account?: number }

interface Props {
  claim: Claim
  providerName: string
  policyName: string
  /** Benefits on the claim's policy, for the coverage hint and prefill. */
  benefits: Benefit[]
  /** Called after a successful approve or reject. */
  onDecided: (decision: Decision) => void
  /** Called when the API says the queue is stale (claim no longer pending / not ours). */
  onStale: () => void
}

/** "Account 2003 · Inst 001 · Transit 34567" */
const accountLabel = (a: BankAccount) =>
  `Account ${a.accountid} · Inst ${a.institutionnumber} · Transit ${a.transfernumber}`

/**
 * Review panel for one claim. Mounted with key={claimid}, so all form state
 * starts fresh for each claim.
 */
export function ReviewPanel({ claim, providerName, policyName, benefits, onDecided, onStale }: Props) {
  const pending = claim.claimstatus === 'Pending'

  const documentQuery = useQuery({
    queryKey: ['claim-documents', claim.claimid],
    // No document row is normal (receipt is optional): treat 404 as "none".
    queryFn: async () => {
      try {
        return await referenceApi.claimDocument(claim.claimid)
      } catch (err) {
        if (isApiError(err) && err.status === 404) return null
        throw err
      }
    },
  })

  return (
    <section className={styles.panel} aria-labelledby="review-title">
      <header className={styles.panelHead}>
        <div>
          <p className="label">Claim</p>
          <h2 id="review-title" className="num">
            #{claim.claimid}
          </h2>
        </div>
        <StatusPill status={claim.claimstatus} />
      </header>

      <dl className={styles.details}>
        <Detail label="Claimant">{claim.claimantname}</Detail>
        <Detail label="Provider">{providerName}</Detail>
        <Detail label="Policy">{policyName}</Detail>
        <Detail label="Submitted amount">
          <span className={`num ${styles.amount}`}>{formatMoney(claim.submittedtotal)}</span>
        </Detail>
        <Detail label="Service date">{formatDate(claim.servicedate)}</Detail>
        <Detail label="Submitted">{formatDate(claim.submissiondate)}</Detail>
        <Detail label="Receipt" wide>
          {documentQuery.isPending ? (
            <span className={styles.muted}>Loading…</span>
          ) : documentQuery.isError ? (
            <span className={styles.muted}>Couldn’t load documents</span>
          ) : documentQuery.data?.receipt ? (
            <span className={`${styles.receipt} num`} title="Receipt reference on file">
              {documentQuery.data.receipt}
            </span>
          ) : (
            <span className={styles.muted}>No receipt on file</span>
          )}
        </Detail>
      </dl>

      {pending ? (
        <ApproveForm claim={claim} benefits={benefits} onDecided={onDecided} onStale={onStale} />
      ) : claim.claimstatus === 'Approved' && claim.payout !== null ? (
        <PayoutSummary paymentId={claim.payout} />
      ) : (
        <p className={styles.decided}>
          This claim was {claim.claimstatus.toLowerCase()}. There’s nothing left to review.
        </p>
      )}
    </section>
  )
}

function Detail({ label, wide = false, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? `${styles.detail} ${styles.wide}` : styles.detail}>
      <dt className="label">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function PayoutSummary({ paymentId }: { paymentId: number }) {
  const q = useQuery({
    queryKey: ['payouts', paymentId],
    queryFn: () => referenceApi.payout(paymentId),
  })
  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>Payout</h3>
      {q.isPending ? (
        <p className={styles.muted}>Loading payout…</p>
      ) : q.isError ? (
        <p className={styles.muted}>Couldn’t load payout #{paymentId}: {q.error.message}</p>
      ) : (
        <dl className={styles.details}>
          <Detail label="Reimbursed">
            <span className={`num ${styles.amount}`}>{formatMoney(q.data.reimbursedamount)}</span>
          </Detail>
          <Detail label="Coverage">
            <span className="num">{q.data.percentagereimbursed}%</span>
          </Detail>
          <Detail label="Paid to">
            <span className="num">Account {q.data.bank_account}</span>
          </Detail>
          <Detail label="Payment date">{formatDate(q.data.paymentdate)}</Detail>
        </dl>
      )}
    </div>
  )
}

function ApproveForm({
  claim,
  benefits,
  onDecided,
  onStale,
}: {
  claim: Claim
  benefits: Benefit[]
  onDecided: Props['onDecided']
  onStale: Props['onStale']
}) {
  // Prefill coverage when the policy has exactly one benefit.
  const [coverage, setCoverage] = useState(() => (benefits.length === 1 ? benefits[0].benefitcoverage : ''))
  const [reimburse, setReimburse] = useState(() => {
    const cents = benefits.length === 1 ? reimbursementCents(claim.submittedtotal, benefits[0].benefitcoverage) : null
    return cents === null ? '' : centsToString(cents)
  })
  const [payTo, setPayTo] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmingReject, setConfirmingReject] = useState(false)
  const confirmRef = useRef<HTMLButtonElement>(null)

  const accountsQuery = useQuery({
    queryKey: ['bank-accounts', { claim: claim.claimid }],
    queryFn: () => referenceApi.bankAccountsForClaim(claim.claimid),
  })
  const accounts = accountsQuery.data ?? []
  // With exactly one account, choose it.
  const payToValue = payTo || (accounts.length === 1 ? String(accounts[0].accountid) : '')

  useEffect(() => {
    if (confirmingReject) confirmRef.current?.focus()
  }, [confirmingReject])

  const clear = (name: FieldName) => {
    setErrors((e) => (e[name] ? { ...e, [name]: undefined } : e))
    setFormError(null)
  }

  function onCoverageChange(value: string) {
    setCoverage(value)
    clear('coverage')
    clear('reimburse')
    // Coverage drives the amount; editing the amount afterwards overrides it.
    const cents = reimbursementCents(claim.submittedtotal, value)
    if (cents !== null) setReimburse(centsToString(cents))
  }

  function showApiError(err: unknown) {
    if (!isApiError(err)) {
      setFormError('Something went wrong. Please try again.')
      return
    }
    const e: ApiError = err
    switch (e.code) {
      case 'claim_not_pending':
        setFormError(`Claim #${claim.claimid} is no longer pending: it may have just been reviewed. The queue has been refreshed.`)
        onStale()
        return
      case 'claim_not_assigned':
        setFormError(`Claim #${claim.claimid} is assigned to another adjuster, so you can’t review it.`)
        onStale()
        return
      case 'claim_not_found':
        setFormError(`Claim #${claim.claimid} no longer exists. The queue has been refreshed.`)
        onStale()
        return
      case 'invalid_reference':
        setErrors({ payTo: 'That bank account no longer exists. Choose another.' })
        void accountsQuery.refetch()
        return
      case 'check_constraint_violated':
        setFormError(`One of the values isn’t allowed: ${e.message}`)
        return
      case 'duplicate_key':
        setFormError('We couldn’t reserve a payment number because others were approving at the same moment. Please approve again.')
        return
    }
    const mapped: Errors = {}
    for (const [key, msgs] of Object.entries(e.fieldErrors)) {
      const f = API_FIELD[key]
      if (f && msgs[0]) mapped[f] = msgs[0]
    }
    if (Object.keys(mapped).length > 0) setErrors(mapped)
    else setFormError(e.message)
  }

  const approve = useMutation({
    mutationFn: (input: { reimbursed_amount: string; percentage_reimbursed: string; bank_account: number }) =>
      approveWithFreshId(claim.claimid, input),
    onSuccess: (_, input) =>
      onDecided({ kind: 'approved', claim, amount: input.reimbursed_amount, account: input.bank_account }),
    onError: showApiError,
  })

  const reject = useMutation({
    mutationFn: () => claimsApi.reject(claim.claimid),
    onSuccess: () => onDecided({ kind: 'rejected', claim }),
    onError: (err) => {
      setConfirmingReject(false)
      showApiError(err)
    },
  })

  const busy = approve.isPending || reject.isPending

  function onSubmit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (busy) return
    setConfirmingReject(false)
    const amount = cleanNumber(reimburse)
    const pct = cleanNumber(coverage)
    const found: Errors = {}
    const submittedCents = toCents(claim.submittedtotal) ?? 0
    if (!amount) found.reimburse = 'Enter the amount to reimburse.'
    else if (!MONEY_RE.test(amount)) found.reimburse = 'Enter an amount like 81 or 81.00.'
    else if ((toCents(amount) ?? 0) > submittedCents)
      found.reimburse = `Can’t be more than the ${formatMoney(claim.submittedtotal)} submitted.`
    if (!pct) found.coverage = 'Enter the coverage percentage.'
    else if (!MONEY_RE.test(pct) || (toCents(pct) ?? 0) > 10_000) found.coverage = 'Enter a percentage from 0 to 100.'
    if (!payToValue) found.payTo = 'Choose the account to pay.'
    setErrors(found)
    setFormError(null)
    if (Object.keys(found).length > 0) {
      const first = (['reimburse', 'coverage', 'payTo'] as const).find((f) => found[f])
      if (first) document.getElementById(`approve-${first}`)?.focus()
      return
    }
    approve.mutate({
      reimbursed_amount: centsToString(toCents(amount) ?? 0),
      percentage_reimbursed: centsToString(toCents(pct) ?? 0),
      bank_account: Number(payToValue),
    })
  }

  const coverageHint =
    benefits.length === 0
      ? 'No benefits on file for this policy.'
      : benefits.map((b) => `${b.benefittype} ${b.benefitcoverage}%`).join(' · ')

  const amountLabel = MONEY_RE.test(cleanNumber(reimburse)) ? formatMoney(cleanNumber(reimburse)) : null

  return (
    <form className={styles.section} onSubmit={onSubmit} noValidate aria-busy={busy || undefined}>
      <h3 className={styles.sectionTitle}>Decision</h3>
      <fieldset className={styles.formGrid} disabled={busy}>
        <legend className="sr-only">Approve claim #{claim.claimid}</legend>

        <Field id="approve-reimburse" label="Reimburse ($)" error={errors.reimburse}>
          <MoneyInput
            id="approve-reimburse"
            value={reimburse}
            placeholder="0.00"
            onChange={(e) => {
              setReimburse(e.target.value)
              clear('reimburse')
            }}
            {...describedBy('approve-reimburse', errors.reimburse)}
          />
        </Field>

        <Field id="approve-coverage" label="Coverage (%)" hint={coverageHint} error={errors.coverage}>
          <Input
            id="approve-coverage"
            inputMode="decimal"
            autoComplete="off"
            className="num"
            value={coverage}
            placeholder="0.00"
            onChange={(e) => onCoverageChange(e.target.value)}
            {...describedBy('approve-coverage', errors.coverage, true)}
          />
        </Field>

        <div className={styles.wideField}>
          <Field id="approve-payTo" label="Pay to" error={errors.payTo}>
            <Select
              id="approve-payTo"
              value={payToValue}
              onChange={(e) => {
                setPayTo(e.target.value)
                clear('payTo')
              }}
              disabled={accountsQuery.isPending}
              {...describedBy('approve-payTo', errors.payTo)}
            >
              <option value="">
                {accountsQuery.isPending
                  ? 'Loading…'
                  : accountsQuery.isError
                    ? 'Couldn’t load accounts'
                    : accounts.length === 0
                      ? 'No bank account on file'
                      : 'Choose an account'}
              </option>
              {accounts.map((a) => (
                <option key={a.accountid} value={a.accountid}>
                  {accountLabel(a)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </fieldset>

      {formError && (
        <p className={styles.formError} role="alert">
          {formError}
        </p>
      )}

      {confirmingReject ? (
        <div className={styles.confirm} role="alertdialog" aria-labelledby="reject-confirm-text">
          <p id="reject-confirm-text">
            Reject claim <span className="num">#{claim.claimid}</span> for {claim.claimantname}? This can’t be undone.
          </p>
          <div className={styles.actions}>
            <Button variant="secondary" onClick={() => setConfirmingReject(false)} disabled={busy}>
              Cancel
            </Button>
            <Button ref={confirmRef} className={styles.danger} onClick={() => reject.mutate()} disabled={busy}>
              {reject.isPending ? 'Rejecting…' : 'Yes, reject'}
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            className={styles.rejectButton}
            onClick={() => {
              setFormError(null)
              setConfirmingReject(true)
            }}
            disabled={busy}
          >
            Reject
          </Button>
          <Button type="submit" disabled={busy}>
            {approve.isPending ? 'Approving…' : amountLabel ? `Approve ${amountLabel}` : 'Approve'}
          </Button>
        </div>
      )}
    </form>
  )
}
