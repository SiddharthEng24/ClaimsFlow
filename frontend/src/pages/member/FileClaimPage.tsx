import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { isApiError, type ApiError } from '../../api/client'
import { claimsApi, referenceApi } from '../../api/endpoints'
import { queryKeys, usePolicies, useProviders } from '../../api/queries'
import type { Claim, FileClaimInput } from '../../api/types'
import { useAuth } from '../../auth/useAuth'
import { Button, LinkButton } from '../../components/Button'
import { Field, Input, MoneyInput, Select } from '../../components/form/Field'
import { describedBy } from '../../components/form/fieldAria'
import { centsToString, toCents } from '../../lib/money'
import { paths } from '../../routes/paths'
import styles from './FileClaimPage.module.css'

type FieldName = 'policy' | 'provider' | 'serviceDate' | 'amount' | 'claimant' | 'receipt'
type Values = Record<FieldName, string>
type Errors = Partial<Record<FieldName, string>>

/** API body field -> form field, for {field: [messages]} validation errors. */
const API_FIELD: Record<string, FieldName> = {
  policy: 'policy',
  provider: 'provider',
  service_date: 'serviceDate',
  submitted_total: 'amount',
  claimant_name: 'claimant',
  receipt: 'receipt',
}

/** Digits with up to 2 decimals; a leading "-" is let through so the
 *  database CHECK constraint (not this form) is what rejects negatives. */
const AMOUNT_RE = /^-?\d+(\.\d{1,2})?$/

function todayIso(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** "$1,234.5" -> "1234.5"; leaves anything else for validation to reject. */
const cleanAmount = (raw: string) => raw.trim().replace(/[$,\s]/g, '')

/** Client-side checks for things the user can fix before a round trip. */
function validate(v: Values, today: string): Errors {
  const e: Errors = {}
  if (!v.policy) e.policy = 'Choose the policy this claim is for.'
  if (!v.provider) e.provider = 'Choose the service provider.'
  if (!v.serviceDate) e.serviceDate = 'Enter the date of service.'
  else if (v.serviceDate > today) e.serviceDate = 'The date of service can’t be in the future.'
  const amount = cleanAmount(v.amount)
  if (!amount) e.amount = 'Enter the amount you’re claiming.'
  else if (!AMOUNT_RE.test(amount)) e.amount = 'Enter an amount like 120 or 120.50.'
  if (!v.claimant.trim()) e.claimant = 'Enter the name of the person who received the service.'
  else if (v.claimant.trim().length > 100) e.claimant = 'Keep the name under 100 characters.'
  if (v.receipt.trim().length > 255) e.receipt = 'Keep the receipt reference under 255 characters.'
  return e
}

/**
 * Get a fresh claim ID and file. The ID is MAX+1, so someone filing at the same
 * moment can take it first (409 duplicate_key): then fetch a new one and retry once.
 */
async function fileWithFreshId(input: Omit<FileClaimInput, 'claim_id'>): Promise<Claim> {
  const attempt = async () => {
    const { claim_id } = await referenceApi.nextIds()
    return claimsApi.file({ ...input, claim_id })
  }
  try {
    return await attempt()
  } catch (err) {
    if (isApiError(err) && err.code === 'duplicate_key') return attempt()
    throw err
  }
}

export function FileClaimPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const policiesQuery = usePolicies()
  const providersQuery = useProviders()
  const [today] = useState(todayIso)

  const [values, setValues] = useState<Values>(() => ({
    policy: '',
    provider: '',
    serviceDate: '',
    amount: '',
    claimant: user?.fullname ?? '',
    receipt: '',
  }))
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string | null>(null)

  // Only the member's own policies can be filed against.
  const ownPolicies = useMemo(
    () => (policiesQuery.data ?? []).filter((p) => p.policyholder === user?.certificateid),
    [policiesQuery.data, user?.certificateid],
  )
  const providers = providersQuery.data ?? []
  // With exactly one policy, choose it for them.
  const policyValue =
    values.policy || (ownPolicies.length === 1 ? String(ownPolicies[0].policyid) : '')

  const providerName = (id: string) =>
    providers.find((p) => String(p.providerid) === id)?.name ?? `Provider ${id}`
  const policyName = (id: string) =>
    ownPolicies.find((p) => String(p.policyid) === id)?.description ?? `policy ${id}`

  const set = (name: FieldName) => (value: string) => {
    setValues((v) => ({ ...v, [name]: value }))
    setErrors((e) => (e[name] ? { ...e, [name]: undefined } : e))
    // Changing the policy or provider may fix a pairing error on the other one.
    if (name === 'policy') setErrors((e) => ({ ...e, provider: undefined }))
    setFormError(null)
  }

  const mutation = useMutation({
    mutationFn: fileWithFreshId,
    onSuccess: async (claim) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.claims })
      navigate(paths.member.claims, { state: { filedClaimId: claim.claimid } })
    },
    onError: (err) => showApiError(err),
  })

  function showApiError(err: unknown) {
    if (!isApiError(err)) {
      setFormError('Something went wrong. Please try again.')
      return
    }
    const e: ApiError = err
    switch (e.code) {
      case 'policy_not_owned':
        setErrors({ policy: 'That policy isn’t on your account. Choose one of your own policies.' })
        return
      case 'provider_not_serving_policy':
        setErrors({
          provider: `${providerName(values.provider)} isn’t covered by your ${policyName(policyValue)}. Choose a provider that serves this policy.`,
        })
        return
      case 'check_constraint_violated':
        if (e.message.includes('chk_claim_total')) {
          setErrors({ amount: 'The amount can’t be negative.' })
          return
        }
        setFormError(`One of the values isn’t allowed: ${e.message}`)
        return
      case 'duplicate_key':
        setFormError('We couldn’t reserve a claim number because others were filing at the same moment. Please submit again.')
        return
      case 'invalid_reference':
        setFormError('That policy or provider no longer exists. Reload the page and try again.')
        return
    }
    // {field: [messages]} from request validation
    const mapped: Errors = {}
    for (const [key, msgs] of Object.entries(e.fieldErrors)) {
      const f = API_FIELD[key]
      if (f && msgs[0]) mapped[f] = msgs[0]
    }
    if (Object.keys(mapped).length > 0) {
      setErrors(mapped)
      return
    }
    setFormError(e.message)
  }

  function onSubmit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (mutation.isPending) return
    const current = { ...values, policy: policyValue }
    const found = validate(current, today)
    setErrors(found)
    setFormError(null)
    if (Object.keys(found).length > 0) {
      // Focus the first field that needs attention.
      const first = (['policy', 'provider', 'serviceDate', 'amount', 'claimant', 'receipt'] as const).find(
        (f) => found[f],
      )
      if (first) document.getElementById(`claim-${first}`)?.focus()
      return
    }
    const cents = toCents(cleanAmount(current.amount))
    mutation.mutate({
      policy: Number(current.policy),
      provider: Number(current.provider),
      service_date: current.serviceDate,
      submitted_total: cents === null ? cleanAmount(current.amount) : centsToString(cents),
      claimant_name: current.claimant.trim(),
      ...(current.receipt.trim() ? { receipt: current.receipt.trim() } : {}),
    })
  }

  const refLoading = policiesQuery.isPending || providersQuery.isPending
  const refError = policiesQuery.error ?? providersQuery.error
  const noPolicies = !refLoading && !refError && ownPolicies.length === 0
  const submitting = mutation.isPending

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.crumb}>
          <Link to={paths.member.claims}>← My claims</Link>
        </p>
        <h1>File a claim</h1>
        <p className={styles.lede}>
          Claim a reimbursement for a visit, prescription or other service covered by your plan.
        </p>
      </header>

      {refError ? (
        <div className={styles.card} role="alert">
          <p className={styles.stateTitle}>We couldn’t load your policies and providers</p>
          <p className={styles.stateBody}>{refError.message}</p>
          <Button
            variant="secondary"
            onClick={() => {
              void policiesQuery.refetch()
              void providersQuery.refetch()
            }}
          >
            Try again
          </Button>
        </div>
      ) : noPolicies ? (
        <div className={styles.card}>
          <p className={styles.stateTitle}>No policy on your account</p>
          <p className={styles.stateBody}>
            You need an active policy to file a claim. Contact your plan administrator.
          </p>
        </div>
      ) : (
        <form className={styles.card} onSubmit={onSubmit} noValidate aria-busy={submitting || undefined}>
          <fieldset className={styles.grid} disabled={submitting}>
            <legend className="sr-only">Claim details</legend>

            <Field id="claim-policy" label="Policy" error={errors.policy}>
              <Select
                id="claim-policy"
                value={policyValue}
                onChange={(e) => set('policy')(e.target.value)}
                disabled={refLoading}
                {...describedBy('claim-policy', errors.policy)}
              >
                <option value="">{refLoading ? 'Loading…' : 'Choose a policy'}</option>
                {ownPolicies.map((p) => (
                  <option key={p.policyid} value={p.policyid}>
                    {p.description}
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              id="claim-provider"
              label="Service provider"
              hint="Must be a provider your policy covers."
              error={errors.provider}
            >
              <Select
                id="claim-provider"
                value={values.provider}
                onChange={(e) => set('provider')(e.target.value)}
                disabled={refLoading}
                {...describedBy('claim-provider', errors.provider, true)}
              >
                <option value="">{refLoading ? 'Loading…' : 'Choose a provider'}</option>
                {providers.map((p) => (
                  <option key={p.providerid} value={p.providerid}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>

            <Field id="claim-serviceDate" label="Date of service" error={errors.serviceDate}>
              <Input
                id="claim-serviceDate"
                type="date"
                max={today}
                value={values.serviceDate}
                onChange={(e) => set('serviceDate')(e.target.value)}
                {...describedBy('claim-serviceDate', errors.serviceDate)}
              />
            </Field>

            <Field id="claim-amount" label="Amount claimed" hint="The total on your receipt." error={errors.amount}>
              <MoneyInput
                id="claim-amount"
                placeholder="0.00"
                value={values.amount}
                onChange={(e) => set('amount')(e.target.value)}
                {...describedBy('claim-amount', errors.amount, true)}
              />
            </Field>

            <Field
              id="claim-claimant"
              label="Claimant name"
              hint="The person who received the service. Change it for a dependant."
              error={errors.claimant}
            >
              <Input
                id="claim-claimant"
                autoComplete="name"
                maxLength={100}
                value={values.claimant}
                onChange={(e) => set('claimant')(e.target.value)}
                {...describedBy('claim-claimant', errors.claimant, true)}
              />
            </Field>

            <Field
              id="claim-receipt"
              label="Receipt reference"
              optional
              hint="The receipt or invoice number, e.g. RCPT-9004."
              error={errors.receipt}
            >
              <Input
                id="claim-receipt"
                maxLength={255}
                autoComplete="off"
                value={values.receipt}
                onChange={(e) => set('receipt')(e.target.value)}
                {...describedBy('claim-receipt', errors.receipt, true)}
              />
            </Field>
          </fieldset>

          {formError && (
            <p className={styles.formError} role="alert">
              {formError}
            </p>
          )}

          <div className={styles.footer}>
            <p className={styles.footnote}>Your claim goes to an adjuster for review after you submit it.</p>
            <div className={styles.actions}>
              <LinkButton to={paths.member.claims} variant="secondary">
                Cancel
              </LinkButton>
              <Button type="submit" disabled={submitting || refLoading}>
                {submitting ? 'Submitting…' : 'Submit claim'}
              </Button>
            </div>
          </div>
        </form>
      )}
    </div>
  )
}
