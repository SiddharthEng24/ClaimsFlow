# Claimsflow - Change Log

Every change to the database schema and the project is recorded here, newest first.
Format: date, what changed, why, and how to revert if you disagree.

---

## 2026-12-06 - README rewritten as a full setup and user guide; SQL statements document

Documentation only. No code or schema change.

- **`README.md`** now takes someone from a fresh clone to a running app:
  - **Setup:** the tools needed (Python 3.12, MySQL 8.0.16+, Node 20.19+ or
    22.12+), API setup, the four database build steps (with PowerShell
    versions), and starting the API and the web app.
  - **Using the app:** the logins, a user guide for members and adjusters,
    and a five-minute demo script that covers every feature.
  - **Reference:** day-to-day commands, a troubleshooting table and the
    project layout.
  - **The existing API reference** is kept below the guide. Three fixes:
    - Example URLs now use `localhost`.
    - The note on bank accounts filtered by `?claim=` now says 404 instead
      of `[]`, matching the scoping change below.
    - "Known gaps" now says plainly that the four SQL views exist in
      `schema.sql` but no endpoint uses them yet.
- **New `docs/SQL_STATEMENTS.md`**, for the final report ("SQL statements
  for each of the transactions implemented"):
  - the changes since the GPR3 submission
  - the full DDL, indexes, views, stored procedures and triggers
  - the statements the API runs for each user action: role lookup, My claims,
    filing (next ID, adjuster pick, `CALL sp_FileClaim`), the review queue
    lookups, and approve and reject
  - the database error codes and how each maps to an HTTP status
  - the seed data

  The DDL, procedures and seed data are copied verbatim from `schema.sql` and
  `seed.sql`. The section 7 statements were captured from the running API and
  each one was run against the database.

## 2026-12-06 - Payouts, claim documents and bank accounts are scoped to the adjuster's claims

Follows the entry below. Those three adjuster-only endpoints were still open
to every adjuster. Each now returns only rows tied to a claim assigned to the
requesting adjuster (`Claim.EmployeeID`). The change is in `claims/views.py`
only; there's no schema change.

- **`/api/payouts/`:** only payouts referenced by an assigned claim's
  `PaymentID`.
- **`/api/claim-documents/`:** only documents of assigned claims.
- **`/api/bank-accounts/`:** only accounts of policyholders who have an
  assigned claim, since an account links to a claim through the claim's
  policyholder.
  - **Shared policyholders:** if a policyholder has claims with two
    adjusters, both adjusters see that policyholder's accounts.
  - **`?claim=` for a claim that isn't assigned to you, or doesn't exist:**
    404 "No claim N is assigned to you." This is the same answer
    `/api/claims/{id}/` gives, so it doesn't reveal claims outside your queue.
    Before this change, such a request returned the accounts.
- **Out-of-scope rows by ID:** asking for one by ID (e.g.
  `/api/payouts/7002/`) gives 404. Members still get 403 on all three
  endpoints.
- **README:** the endpoint table and the 404 row are updated.
- **Tested as amrita (5001), against the live API:**

  | Request | Result |
  |---|---|
  | `bank-accounts/?claim=8003` | 200, account 2003 |
  | `claim-documents/8003/` | 200, `RCPT-9003` |
  | `bank-accounts/?claim=8002` | 404 |
  | `claim-documents/8002/` | 404 |
  | `bank-accounts/2002/` | 404 |
  | `payouts/7002/` | 404 |
  | `bank-accounts/?claim=9999` | 404 |
  | `bank-accounts/?claim=abc` | 400 |

  Her unfiltered lists are accounts 2001 and 2003, documents 8001 and 8003,
  and payout 7001.
- **Tested as adjuster 5002, with a temporary login (since deleted):** sees
  only 8002, account 2002 and payout 7002. Claim 8003's account and document
  give 404.
- **To revert:** restore the previous `PayoutViewSet` /
  `ClaimDocumentViewSet` querysets and drop the `_assigned_claims` filtering
  in `BankAccountViewSet`.

## 2026-12-06 - Adjusters only see and decide their assigned claims; "Review queue" screen

**Backend (`claims/views.py`), no schema change.**
- `GET /api/claims/` and `/api/claims/{id}/` for an adjuster now return only
  claims whose `Claim.EmployeeID` is that adjuster. Before this they returned
  every claim. Another adjuster's claim gives 404, the same as a member asking
  for someone else's claim.
- `POST /api/claims/{id}/approve/` and `/reject/` now refuse a claim assigned
  to another adjuster with **403 `claim_not_assigned`**. This check runs before
  the procedure `CALL`. A claim that doesn't exist still reaches the procedure,
  which returns 404 `claim_not_found`. The check sits outside the procedure's
  transaction. That's safe because nothing in the API reassigns a claim once
  it's filed.
- README: the endpoint table and the error table are updated to match.
- Checked with curl as amrita (employee 5001):
  - the list returns 8001 and 8003 only
  - GET 8002 → 404
  - approve or reject 8002 → 403
  - approve 9999 → 404
  - approve 8001 → 409 `claim_not_pending`
- **Not scoped yet:** `/api/bank-accounts/`, `/api/claim-documents/` and
  `/api/payouts/` are still open to every adjuster. They're adjuster-only
  but not limited to assigned claims.
- **To revert:** drop the `ADJUSTER` branch in `ClaimViewSet.get_queryset` and
  the `_not_assigned` checks.

**Frontend: `/adjuster/queue` replaces the stub.**
- **Header:** the pending count, plus filter pills Pending (the default),
  Approved and All assigned. Each pill shows a count. The filter and the
  selected claim are kept in the URL (`?status=&claim=`).
- **Left:** a list of the adjuster's claims. Each row is a button showing the
  ID, claimant, submitted amount and submission date. The selected row is
  highlighted and marked `aria-current`.
- **Right, the claim:** claimant, provider name, policy name, submitted
  amount, service date and the receipt.
  - Names come from the cached reference lists.
  - The receipt comes from `/api/claim-documents/{id}/`. It is a reference
    string (e.g. `RCPT-9003`), not a link, because the API stores no files.
- **Right, the decision form:**
  - **Coverage (%):** pre-filled when the policy has exactly one benefit. The
    policy's benefits are listed as a hint.
  - **Reimburse ($):** recalculated from coverage in integer units. It can't
    exceed the submitted amount.
  - **Pay to:** filled from `/api/bank-accounts/?claim={id}`. It's chosen
    automatically when there's only one account.
  - **Approved claims** show their payout (`/api/payouts/{id}/`) instead of
    the form.
- **Approve:** calls `GET /api/next-ids/` for `payment_id`, then `POST
  approve`. If that returns `duplicate_key`, it fetches a new ID and retries
  once.
- **Reject:** asks for an inline confirmation first. Focus moves to "Yes,
  reject".
- **Errors** appear inline:
  - `claim_not_pending`, `claim_not_assigned` and `claim_not_found` also
    refresh the queue.
  - `invalid_reference` is shown on the Pay to field.
  - Check-constraint and field errors are shown too.
- **On success:** a notice appears, the selection moves to the next claim,
  and the claims query is invalidated.
- **States:** loading skeleton, error with a retry button, and an empty state
  for each filter ("No pending claims"). The two panels stack below 900px.
- `Button` now accepts a `ref`. The unused `PageStub` / `stubs.tsx` are
  removed.
- **Tested in headless Chrome as amrita**, resetting `seed.sql` after each run:
  - **Approve 8003:** it pre-fills 90.00% / $81.00 / account 2003. A simulated
    409 shows inline. The real approve creates payout 7003 ($81.00, 90.00%,
    account 2003), confirmed in the DB. The queue then shows "No pending
    claims".
  - **Reject 8003:** Cancel makes no API call. Confirming sets the claim to
    Rejected.
  - **Phone width (390px):** no horizontal overflow, and the panels stack.
- **Design reference:** `frontend/design-reference/4-adjuster.png` isn't in
  the repo. The layout follows the written spec and the tokens.

## 2026-12-06 - Member "File a claim" screen

`/member/claims/new` is now a real form, replacing the stub. It's frontend
only; it relies on the adjuster auto-assignment entry below.

- **Fields:** exactly six, each matching a backend field.
  - **Policy:** only the member's own policies (`/api/policies/` filtered to
    `policyholder == certificateid`). It's chosen automatically when the
    member has just one.
  - **Service provider:** all providers. There's no providers-for-policy
    endpoint, so a bad pairing comes back from `sp_FileClaim` and is shown
    inline.
  - **Date of service:** can't be in the future.
  - **Amount claimed:** a `$` input. The value stays a string and is
    normalised to two decimals in integer cents.
  - **Claimant name:** pre-filled from `/api/me/`, and editable for a
    dependant.
  - **Receipt reference:** optional.

  There's no benefit type, notes or adjuster field.
- **Submitting:** the form calls `GET /api/next-ids/` for `claim_id`, then
  `POST /api/claims/file/`. If that returns 409 `duplicate_key`, it fetches a
  new ID and retries **once**. On success, the claims list is refreshed and
  the app goes to `/member/claims`, which shows a "Claim #N submitted"
  banner. The banner doesn't come back after a reload.
- **Errors are shown inline,** and the form keeps working after each one:
  - 403 `policy_not_owned` appears on the Policy field.
  - 400 `provider_not_serving_policy` appears on the Provider field, naming
    both the provider and the policy.
  - 400 `check_constraint_violated` from `chk_claim_total` appears on the
    Amount field as "The amount can't be negative".
  - Request-validation errors (`{field: [msgs]}`) go to the matching field.
  - A second 409, `invalid_reference`, and anything else show as a message
    above the buttons.
- **Client-side checks:** only required fields, the amount format, the date,
  and lengths. A leading minus is allowed on purpose, so that negative amounts
  are rejected by the database CHECK constraint, which is the single source
  of truth.
- **New reusable pieces:** `components/form/Field` (label, control, hint and
  inline error, with the right `aria-*` attributes), `Input`, `Select` and
  `MoneyInput`.
- **Phone width:** the two-column grid becomes one column, and the buttons
  fill the width.
- **Verified:** build, type-check and lint are clean. A headless-Chrome run as
  `siddharth` passed 21 checks against the live API:
  - **Real errors:** provider 6003 on policy 3001 was rejected, and a
    negative amount was rejected by the CHECK constraint. Neither wrote
    anything.
  - **Real filing:** claim 8004 went in as Pending, auto-assigned to
    adjuster 5002, with receipt RCPT-9004. Its first POST was a simulated
    409, so this also tested the retry.
  - **Simulated in the browser:** `policy_not_owned`, which the form can't
    produce because it only lists the member's policies, and a 409 on both
    attempts.
  - The database was reset with `seed.sql` afterwards.

## 2026-12-06 - The API assigns the adjuster when a claim is filed

Members no longer send `adjuster` when filing, and can't choose one. API and
docs change only: no schema change, and `sp_FileClaim` is unchanged.

- **What the endpoint does now:** `POST /api/claims/file/` picks the adjuster
  itself before calling `sp_FileClaim`. It chooses the adjuster with the
  fewest Pending claims, using one raw SQL query over `Adjuster` LEFT JOIN
  `Claim` (`procedures.SQL_PICK_ADJUSTER`). Because of the LEFT JOIN,
  adjusters with no claims count as 0, so it still works when nobody has
  claims yet. Ties go to the lower EmployeeID. If there are no adjusters at
  all, the endpoint returns 503 `no_adjuster_available`.
- **Sending `adjuster` is now an error.** It returns 400 instead of being
  silently ignored, so no client thinks it picked the adjuster. Members still
  get 403 on `/api/adjusters/`.
- **Concurrency:** the pick isn't locked. Two claims filed at the same moment
  can land on the same adjuster, which only unbalances the load by one claim.
- **Docs and types:** the README's file-claim body and field table no longer
  list `adjuster`, and the errors table now includes 503. The frontend
  `FileClaimInput` type no longer has `adjuster`.
- **Verified against the live API** (as `siddharth`), with the seed data
  starting at 5001 having 1 Pending claim and 5002 having 0:
  - Filing 8004 assigned it to **5002**, and the record has EmployeeID 5002.
  - Filing 8005 next (now tied 1-1) assigned it to **5001**.
  - Sending an `adjuster` returned 400.
  - The pick still returns an adjuster when there are no claims at all. This
    was tested in a rolled-back transaction.
  - The database was reset with `seed.sql` afterwards.

## 2026-12-06 - Members can see the payout on their own claims

The earlier "My claims" entry noted that members couldn't see reimbursed
amounts. This fixes it with an API change only: no schema change and no
model re-sync.

- **API:** claim responses have a new read-only field, `payout_details`:
  `{reimbursedamount, percentagereimbursed, paymentdate}`. It's filled in
  only when the logged-in user is the member who owns the claim and the claim
  has a payout. Otherwise it's `null`: Pending claims, adjusters (who use
  `/api/payouts/`), and any claim not owned by the requester. The bank account
  isn't included. `/api/payouts/` is still adjuster-only.
- **Why the check is in the serializer:** a member's claim list is already
  limited to their own claims. The serializer checks ownership again, so a
  future endpoint can't leak someone else's payout by mistake.
- **Performance:** members' claim queries join the payout
  (`select_related`), so there's no extra query per row. The
  file/approve/reject responses now pass the request to the serializer too.
- **Frontend:** the first tile is back to **"Reimbursed this year"**. It adds
  up `reimbursedamount` for approved claims paid this year (by `paymentdate`,
  falling back to the submission year), with the submitted total as the
  caption. Approved claims show "$X reimbursed" under the amount.
- **Verified:**
  - API as `siddharth`: claim 8001 has `payout_details` with 240.00, 80.00
    and 2026-03-10. Brian's claim 8002 is still a 404, and `/api/payouts/` is
    still 403.
  - API as `amrita`: `payout_details` is `null` on every claim.
  - Serializer-level checks: serializing 8002 with Siddharth as the
    requester gives `null`, and the member list makes one joined payout
    query.
  - The approve response still works. The database was reset with `seed.sql`
    afterwards.
  - Browser: the tile reads "$240.00" and claim 8001 shows "$240.00
    reimbursed". Simulated data with several payouts confirmed that only
    this year's payouts count and that the cents add up exactly.
- **README:** the Claim resource section documents `payout_details`.

## 2026-12-06 - Member "My claims" screen

`/member/claims` is now the real screen, replacing the stub.

- **Header:** a greeting with the member's first name ("Good evening,
  Siddharth"), the "My claims" title, and a "File a claim" button linking to
  `/member/claims/new`.
- **Summary tiles,** worked out from the member's own `GET /api/claims/`:
  - **Approved this year:** the submitted total of claims approved this year.
  - **Claims filed:** the number filed this year.
  - **Awaiting review:** the number of Pending claims, with their total.

  "This year" is the submission date's year. Totals are added up exactly in
  integer cents (`src/lib/money.ts`). Amounts are never turned into floats.
- **Claims table:** Claim (the ID, then the policy name, plus "for <name>" if
  the claimant isn't the member), Service date, Provider, Amount (right-aligned,
  tabular numbers) and Status (a `StatusPill`). Provider and policy IDs are
  mapped to names using `/api/providers/` and `/api/policies/`, falling back
  to the ID if a list fails to load. Newest claims come first.
- **Status filter:** All / Pending / Approved pills with counts, filtering the
  loaded list in the browser. The filter is kept in the URL
  (`?status=pending`), so it survives a reload.
- **States:** placeholder rows and tiles while loading; an error message with
  "Try again"; "No claims yet" with a link to file one; and an empty-filter
  message with "Show all claims".
- **Phone width:** the table scrolls sideways inside its card, the tiles stack,
  and the sidebar sits on top.
- **New reusable pieces:** `DataTable`, `StatTile`, `FilterPills`,
  `Button`/`LinkButton`, the query hooks in `src/api/queries.ts`, and
  `src/lib/money.ts` and `src/lib/dates.ts`.
- **Verified:** build, type-check and lint are clean. A headless-Chrome run
  passed 25 checks against the live API with the `siddharth` login. Loading,
  error, empty and several-claims cases were simulated in the browser, so
  the database was not changed.
- **Differences from the spec (the API doesn't provide the data):**
  - **Benefit:** a claim links to a policy, not a benefit, and policy 3001
    has two benefits. The Claim column shows the policy name instead.
  - **Reimbursed amount:** `/api/payouts/` returns 403 for members, so the
    first tile shows the approved submitted total, labelled "Approved this
    year", not "Reimbursed this year". Fixing this needs a backend change,
    for example adding the reimbursed amount to members' claim responses.
  - **Design reference:** `frontend/design-reference/2-member.png` isn't in the
    repo, so the layout follows the spec and the tokens only.

## 2026-12-06 - Frontend skeleton (Vite + React + TypeScript)

The React frontend now lives in `frontend/`. This stage builds the
foundations only; the real screens come next. See `frontend/CLAUDE.md` for
the stack and the design tokens.

- **Scaffold:** Vite 8, React 19, TypeScript, plus `react-router-dom` 7 and
  `@tanstack/react-query` 5. No component library and no axios, as
  `frontend/CLAUDE.md` requires.
- **Config:** `frontend/.env` sets `VITE_API_URL=http://localhost:8000`. It is
  git-ignored along with `node_modules`; copy `frontend/.env.example` to make
  your own.
- **Design tokens:** `src/styles/tokens.css` holds every color, radius, type
  size and spacing value from `frontend/CLAUDE.md` as CSS variables. It also
  adds the `.label` and `.num` (tabular numbers) helper classes. Fraunces and
  IBM Plex Sans load from Google Fonts in `index.html`.
- **API client:** `src/api/client.ts` wraps fetch. It sends
  `Authorization: Token <key>` and turns all of the backend's error shapes
  (`{detail}`, `{error, message}`, `{field: [msgs]}`) into one `ApiError`
  with `status`, `code`, `message` and `fieldErrors`. A 401 on a request that
  carried the token logs the user out. `src/api/types.ts` and
  `src/api/endpoints.ts` type every endpoint in the README.
- **Auth:** `AuthProvider` keeps the token in `localStorage`. Login posts to
  `/api/auth/token/`, then loads `/api/me/`. Logout forgets the token and
  clears cached data, because the API has no logout endpoint.
- **Routing:** `/login`, `/member/claims`, `/member/claims/new`,
  `/adjuster/queue` and `/no-access`. Signed-out users go to `/login`. Each
  role can only open its own area, and a login with `role: null` sees the
  no-access screen.
- **Shell:** `AppShell` has a light sidebar for members and a dark one
  (`--nav-dark`) for adjusters. The sidebar stacks above the content at phone
  width. `StatusPill` shows Pending, Approved, Rejected and Closed in their
  token colors. The three screens are stubs.
- **Verified:** `npm run build` (type-check plus build) and `npm run lint`
  are clean. A headless-Chrome run against the live API passed 22 checks:
  login with `siddharth` and `amrita`, a wrong password, role redirects,
  role-null no-access, reload, logout, a stale token, and phone layout.
- **Note:** `--faint` (#8A938F) on white is about 3.2:1 contrast, below the
  4.5:1 target in `frontend/CLAUDE.md`. Labels use it as specified; it needs
  a decision before the screens are built.

## 2026-12-02 - Ignore local Claude Code settings

- Added `.claude/settings.local.json` to `.gitignore`. It is a per-user file
  (it turns off commit and PR attribution for this checkout) and must not be
  committed.
- Earlier commit messages on `main` were rewritten to remove automated
  `Co-Authored-By` trailers. No file contents or dates changed. The old
  history is kept on the local branch `backup-before-attribution-cleanup`.
- Revert: delete the `.gitignore` line.

## 2026-12-02 - /api/me/ and bank-account lookup (README gaps closed)

- **`GET /api/me/`** (any logged-in user) returns the caller's own identity:
  `username`, `role` (`member` / `adjuster` / `null`), `enduserid`,
  `certificateid` (members only, otherwise null), `employeeid` (adjusters
  only, otherwise null), `fullname`, `email`. It reads only the caller's own
  UserProfile and EndUser; there is no parameter to ask about anyone else.
  A login not linked to an EndUser (e.g. a future admin account) gets 200 with
  `role: null` instead of an error, so the frontend can always call it after
  login. Why: members cannot read `/api/policyholders/`, so the frontend had
  no way to learn the user's role or CertificateID.
- **`GET /api/bank-accounts/`** (adjuster only; read-only) returns
  `accountid`, `institutionnumber`, `transfernumber`, `policyholder`.
  - Filter `?policyholder=<CertificateID>` or `?claim=<ClaimID>` (the claim's
    policyholder's accounts).
  - Always a list, because the schema allows a policyholder several accounts.
  - Unknown IDs give `[]`; a non-integer filter returns 400.
  - Why: `approve` needs `bank_account`, and no endpoint exposed bank accounts.
- README: new "Who am I" section; endpoint table, Bank account resource, and
  a step-by-step approve form flow (next-ids -> bank-accounts?claim= ->
  approve). Both items removed from "Known gaps".
- Read-only ORM queries on unmanaged models; schema.sql unchanged.
- Verified (dev server), 16/16:
  - me: 401 without a token; member and adjuster payloads exactly as above;
    a temporary unlinked login gets `role: null` with all IDs null; POST
    returns 405.
  - bank-accounts: 401 without a token; 403 for a member and for the
    unlinked login; the adjuster gets all 3 rows; `?policyholder=1003` and
    `?claim=8003` give [2003]; `?claim=8001` gives [2001]; `?claim=9999`
    gives []; `?policyholder=abc` returns 400; `/2002/` returns 200.
  - End-to-end: approved 8003 using the payment_id from next-ids and the
    bank_account from `?claim=8003` (200).
  - Regression: the auth suite (28) and the next-ids/CORS suite pass.
  - Temporary login deleted; database re-seeded.

---

## 2026-12-02 - Next-ID helper, CORS, frontend handoff README

- **`GET /api/next-ids/`** returns `{"claim_id", "payment_id"}`, computed as
  `COALESCE(MAX(id), 8000/7000) + 1` from Claim and Payout via raw SQL.
  Members and adjusters can call it. It lets the frontend fill in the
  caller-supplied primary keys (the schema has no AUTO_INCREMENT).
  **Not concurrency-safe:** two clients can read the same value, and the second
  insert gets 409 `duplicate_key`, which the frontend should retry on.
  Production would use AUTO_INCREMENT or a sequence. This is documented in the
  code and README.
- **CORS** enabled with django-cors-headers (already in requirements.txt):
  `CorsMiddleware` added before `CommonMiddleware`, with
  `CORS_ALLOWED_ORIGINS = http://localhost:3000, http://localhost:5173`. The
  token `Authorization` header is allowed by the package defaults.
  `127.0.0.1:<port>` origins are not allowed; the README tells the frontend to
  use `localhost`.
- **`SECRET_KEY`** is now read from `DJANGO_SECRET_KEY` if set. The committed
  fallback is the original development key, marked dev-only, because this
  push makes it public.
- **README.md** rewritten as the frontend handoff:
  - local setup and the rebuild sequence (`schema.sql` -> `migrate` ->
    `seed.sql` -> `create_test_users`), including PowerShell notes
  - dev logins and the token flow, with a fetch example and CORS notes
  - the full endpoint table with the role each requires
  - JSON conventions and example payloads for every resource
  - workflow request bodies, the next-ID endpoint, and every error code
  - known gaps
- Known gaps recorded in the README (not built):
  - No `GET /api/me/`, so the frontend can't look up the logged-in user's role
    or CertificateID.
  - No bank-account endpoint, though approve needs `bank_account`.
  - No document upload; no pagination.
- Verified on the dev server:
  - next-ids: 401 without a token; member and adjuster both get
    `{"claim_id": 8004, "payment_id": 7003}`.
  - Fetched ID used to file 8004, then claim_id advanced to 8005.
  - Fetched payment_id 7003 used to approve 8004, then payment_id advanced to 7004.
  - Re-using 8004 returns 409 `duplicate_key`.
  - CORS preflight from localhost:5173 and localhost:3000: 200 with matching
    `Access-Control-Allow-Origin` and `authorization` allowed. A real GET from
    5173 carries the header; `http://evil.example` gets no header.
  - Regression: the 28-check auth suite passes. Database re-seeded afterwards.

---

## 2026-12-02 - schema.sql: sp_FileClaim checks policy ownership and provider

### schema.sql change (database rebuilt)
- **`sp_FileClaim` now validates before inserting anything**, inside its
  transaction (its existing exit handler rolls back and re-signals):
  1. Policy must exist: `SIGNAL 45000`, `MYSQL_ERRNO 45005`,
     "Policy N does not exist."
  2. Policy must belong to the filing policyholder
     (`InsurancePolicy.CertificateID = p_CertificateID`): `MYSQL_ERRNO 45003`,
     "Policy N does not belong to policyholder M." The message does not
     reveal the real owner.
  3. Provider must serve that policy (a `ProvidesService` row for
     `p_PolicyID` + `p_ProviderID`): `MYSQL_ERRNO 45004`,
     "Provider P does not serve policy N."
  Ownership is checked before the provider, so probing someone else's policy
  always gives the ownership error and reveals nothing about its providers.
- Why: closes the gap found in the auth stage. A member could file a claim
  against another policyholder's policy (verified then: 201), because the
  procedure only had FK checks. It also enforces that the provider is one the
  policy covers, which until now ProvidesService described but nothing enforced.
- 45005 was not in the original request. Without it, a nonexistent policy
  would have been reported as an ownership failure (403).
- Seed data is unaffected: all three seeded claims already satisfy both rules
  (and seed.sql inserts claims directly, not via the procedure).
- **Diverges further from the submitted GPR3** (no stored procedures there;
  this adds business rules GPR3 did not state). Update the GPR3 doc if
  resubmitted.
- **Teammates must rebuild:** `schema.sql` -> `manage.py migrate` -> `seed.sql`
  -> `manage.py create_test_users`. No model change.

### API change (`claims/procedures.py`)
- New mappings:
  - 45003: **403** `policy_not_owned`
  - 45004: **400** `provider_not_serving_policy`
  - 45005: **400** `invalid_reference`

### Verified (after the full rebuild)
- As member `siddharth` (PolicyHolder 1001, owns policy 3001):
  - Brian's policy 3002 + provider 6002 (which serves it): **403**, 45003.
  - Own policy 3001 + provider 6003 (does not serve it): **400**, 45004.
  - Tiffany's policy 3003 + provider 6001 (neither owned nor served): **403**
    (ownership checked first).
  - Policy 9999: 400, 45005.
  - None of the failures created a claim row.
  - A valid filing (3001 + 6001) returns 201.
- A direct `CALL sp_FileClaim(...)` with Brian's policy, bypassing the API, is
  also refused (45003), with no open transaction and no row left behind.
- Regression: the 28-check auth suite still passes. Database re-seeded afterwards.
- Revert: remove the three checks (and the variable declarations) from
  `sp_FileClaim`, rebuild, and drop the 45003-45005 mappings.

---

## 2026-12-02 - Authentication and role-based permissions

### New Django-managed tables (outside the insurance schema)
- **Ran `migrate` for the first time** (carve-out approved by Siddharth on
  2026-12-02; recorded under CLAUDE.md rule 2 in a later commit the same day).
  It created only Django's own tables in `Group12_InsuranceDB`:
  `auth_group`, `auth_group_permissions`, `auth_permission`, `auth_user`,
  `auth_user_groups`, `auth_user_user_permissions`, `authtoken_token`,
  `django_admin_log`, `django_content_type`, `django_migrations`,
  `django_session`, and `claims_userprofile`.
- `claims/migrations/0001_initial.py` lists the 13 unmanaged insurance models
  as `CreateModel` operations, but `sqlmigrate` shows them all as `(no-op)`.
  The only real DDL is `CREATE TABLE claims_userprofile` (+ FK to `auth_user`).
- Verified untouched: a fingerprint of every insurance table, view, procedure
  and trigger definition, plus all 13 row counts, was identical before and
  after `migrate`.
- schema.sql not changed. These tables are not in schema.sql and are not
  part of the graded SQL.
- **Rebuild order changed.** schema.sql starts with `DROP DATABASE`, which also
  drops the Django tables, users and tokens. A full rebuild is now:
  `schema.sql` -> `manage.py migrate` -> `seed.sql` -> `manage.py create_test_users`.
  Re-running only `seed.sql` keeps users and tokens (verified: tokens issued
  before a reseed still work after it).

### Link model `UserProfile` (managed, `claims/models.py`)
- `user` is a OneToOne to Django's `User`; `enduser` points at `EndUser` by
  `EndUserID`.
- `enduser` uses `db_constraint=False` (no MySQL foreign key). Why: seed.sql
  runs `DELETE FROM EndUser`, which a real FK from this table would block.
  Seeded EndUserIDs are fixed, so links stay valid across reseeds.
- Hand-written below the inspectdb output; keep it when re-running inspectdb.
- Added `DEFAULT_AUTO_FIELD = BigAutoField` (Django 5.2 warns without it;
  the 6.1-generated settings had dropped it).

### Authentication
- DRF `TokenAuthentication` for the React SPA:
  `POST /api/auth/token/ {"username", "password"}` returns `{"token"}`; then send
  `Authorization: Token <key>`. Wrong credentials return 400.
- `SessionAuthentication` too, so the browsable API can log in at `/api-auth/login/`.
- Default permission is now `IsAuthenticated`: no anonymous access anywhere
  (401). This replaces the earlier "no auth, AllowAny" setting.

### Roles (`claims/permissions.py`)
- Derived, not stored: the linked EndUser is a PolicyHolder ("member", scoped
  to its CertificateID) or an Adjuster ("adjuster"). The ISA triggers guarantee
  it is never both.

  | Endpoint | member | adjuster |
  |---|---|---|
  | policies, providers, benefits | read | read |
  | claims list/retrieve | **own claims only** (others' = 404) | all |
  | claims/file | yes, always as themselves | 403 |
  | claims/{id}/approve, reject | 403 | yes |
  | endusers, policyholders, adjusters, payouts, claim-documents | 403 | read |

- File: `policyholder` is now optional in the body; the API sets it to the
  caller's CertificateID and returns 403 if a different one is sent.
- Decisions not in the original spec: adjusters cannot file; the people/money
  endpoints are adjuster-only; adjusters may approve any claim, not only the
  ones assigned to them.

### Test users (`python manage.py create_test_users`)
- `siddharth` / `claimsflow-member-dev`: member, EndUser 1 (PolicyHolder 1001).
- `amrita` / `claimsflow-adjuster-dev`: adjuster, EndUser 4 (Adjuster 5001).
- Idempotent (re-running resets the passwords and links). The passwords are
  dev-only and public in git. Override them with `CLAIMSFLOW_MEMBER_PASSWORD` /
  `CLAIMSFLOW_ADJUSTER_PASSWORD`. The command refuses to run when `DEBUG` is False.

### Verified (dev server)
- 28/28 checks:
  - Both users obtain tokens; no token returns 401.
  - Member: sees only 8001; Brian's 8002 returns 404; approve/reject return
    403; reference endpoints 200; payouts/endusers/claim-documents 403; files
    8004 as 1001 (201); filing as 1002 returns 403.
  - Adjuster: sees all claims; filing returns 403; approves 8003; rejects 8004;
    re-approving 8003 still returns the procedure's 409.
- Database re-seeded afterwards.

### Known gap (fixed in the next entry: sp_FileClaim ownership/provider checks)
- **A member can file a claim against another policyholder's policy.**
  Verified: `siddharth` filed against policy 3002 (Brian's) and got 201.
  `sp_FileClaim` does not check that `PolicyID` belongs to `CertificateID`
  (nor that the provider serves that policy via ProvidesService). Proposed fix:
  a precondition SIGNAL in `sp_FileClaim` (schema.sql change).
- CORS is still not configured for the React dev server.

---

## 2026-12-02 - schema.sql: sp_FileClaim rolls itself back on failure

- **schema.sql change:** `sp_FileClaim` now has the same
  `DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END` as
  the other two procedures. All three now undo their own work on any error and
  re-raise the original error unchanged, however they are called (API, mysql
  client, Workbench, a teammate's script).
- Why: sp_FileClaim inserts the Claim, then its ClaimDocument, inside one
  transaction. Before this, if the second INSERT failed, the procedure exited
  with its transaction still open, holding the new Claim row uncommitted.
  Only the API wrapper's ROLLBACK cleaned that up; any other caller could
  later COMMIT a Claim without its document.
- Procedure parameters and behaviour on success unchanged. No table/column
  change, so no model re-sync. **Teammates must rebuild:** re-run `schema.sql`
  then `seed.sql`.
- Further divergence from the submitted GPR3 (which had no stored procedures).
- `claims/procedures.py`: docstring updated. The wrapper's ROLLBACK is now a
  defensive no-op for all three procedures and is kept.
- Verified with direct CALLs on one connection, no API wrapper, checking
  `information_schema.INNODB_TRX` for the connection after each failure:
  - Duplicate ClaimID 8001 (1062): 0 open transactions; the existing claim is untouched.
  - Unknown provider (1452): 0 open transactions; no Claim row.
  - **Partial failure:** the Claim INSERT succeeded, then the ClaimDocument INSERT
    failed (forced with a temporary local-only trigger, dropped immediately
    after and gone after the rebuild). 0 open transactions; neither the Claim
    nor the ClaimDocument row remained.
  - A valid filing still commits both rows.
  - Endpoint suite re-run: all 12 checks pass.
  - Database then rebuilt from schema.sql + seed.sql; seeded state and the
    4 real triggers confirmed.
- Revert: remove the handler block from `sp_FileClaim` and rebuild.

---

## 2026-12-02 - schema.sql: precondition checks in sp_ApproveClaim / sp_RejectClaim

### schema.sql change (database rebuilt)
- **`sp_ApproveClaim` and `sp_RejectClaim` now validate the claim themselves,**
  inside their own transaction, before writing anything:
  1. `SELECT 1, ClaimStatus INTO v_found, v_status FROM Claim WHERE ClaimID = p_ClaimID FOR UPDATE`
     locks the claim row until COMMIT/ROLLBACK.
  2. No row: `SIGNAL SQLSTATE '45000'` with `MYSQL_ERRNO = 45001`,
     "Claim N does not exist."
  3. Status not `'Pending'` (NULL included): `SIGNAL SQLSTATE '45000'` with
     `MYSQL_ERRNO = 45002`. Approve: "Claim N is not Pending (current status:
     X) and cannot be approved." Reject: "Cannot reject a non-Pending claim:
     claim N is X."
  4. Only then does approve INSERT the Payout and UPDATE the claim, and reject
     UPDATE the claim.
- Both procedures also got `DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN
  ROLLBACK; RESIGNAL; END`. Any error (these SIGNALs, or an FK/CHECK/
  duplicate-key failure on the Payout INSERT) rolls the whole transaction back,
  releases the row lock, and passes the original error to the caller unchanged.
  `sp_RejectClaim` previously had no transaction at all.
- Custom `MYSQL_ERRNO` values (45001/45002) let the API tell "not found"
  from "not Pending" apart, and both apart from the trigger SIGNALs, which keep
  MySQL's default 1644.
- Why: before this, `sp_ApproveClaim` on a missing claim committed an orphan
  Payout, re-approving created a second payout and orphaned the first, and
  `sp_RejectClaim` would reject an Approved claim while leaving its payout
  linked. `FOR UPDATE` makes concurrent approvals of the same claim
  serialize: the second waits for the lock, then sees `Approved` and SIGNALs.
- `sp_FileClaim` unchanged (FK and duplicate-key errors already cover it).
- **Diverges further from the submitted GPR3** (which had no stored
  procedures; these were added in the schema rebuild and are now also
  stricter). Update the GPR3 doc if resubmitted.
- **Teammates must rebuild:** re-run `schema.sql` then `seed.sql`. This drops
  and recreates `Group12_InsuranceDB`. Models need no re-sync (no table or
  column changed; procedures are invisible to inspectdb).

### API change
- Removed the app-layer pre-check (`SELECT ClaimStatus ...` before the CALL)
  from `claims/procedures.py`. Each endpoint is now a single CALL; the
  procedure's SIGNAL is the source of truth. The wrapper maps
  45001 to **404 `claim_not_found`** and 45002 to **409
  `claim_not_pending`**, returning the procedure's message. Trigger SIGNALs
  (1644) still return 422.
- The wrapper's explicit ROLLBACK stays, now only needed for `sp_FileClaim`,
  which has no exit handler.

### Verified (rebuilt database, dev server, then re-seeded)
- Approve 8003 returns 200. Approving 8003 again returns 409 (45002) with the
  procedure's message.
- Reject 8001 (Approved) returns 409 (45002). Reject 8004 twice: 200, then 409.
- Approve/reject 9999 returns 404 (45001), and no payout is created.
- Approve at 150% returns 400 (CHECK); the claim stays Pending and can still be rejected.
- Concurrency: two simultaneous approvals of the same Pending claim, with
  different PaymentIDs. Exactly one got 200, the other 409, and only one payout
  was created.
- Without the API wrapper, on one connection: after each failing CALL (SIGNAL
  path and CHECK-after-lock path), `information_schema.INNODB_TRX` showed no
  open transaction for the connection, confirming the procedures roll themselves back.
- Server SQL log shows only the CALL per request (no pre-check SELECT).
- Revert: restore the previous procedure bodies in schema.sql, rebuild, and
  restore `require_pending` in `claims/procedures.py`.

---

## 2026-12-02 - Claim write workflow endpoints (stored procedures)

- **Added** three POST actions on the claims viewset. Each calls a stored
  procedure through a raw DB cursor (`claims/procedures.py`), never the ORM:

  | Endpoint | SQL executed (params bound by the driver) |
  |---|---|
  | `POST /api/claims/file/` | `CALL sp_FileClaim(%s, %s, %s, %s, %s, %s, %s, %s, %s)` |
  | `POST /api/claims/{id}/approve/` | `SELECT ClaimStatus FROM Claim WHERE ClaimID = %s` then `CALL sp_ApproveClaim(%s, %s, %s, %s, %s)` |
  | `POST /api/claims/{id}/reject/` | `SELECT ClaimStatus FROM Claim WHERE ClaimID = %s` then `CALL sp_RejectClaim(%s)` |

  Request bodies use the read API's names: file takes `claim_id`,
  `service_date`, `submitted_total`, `claimant_name`, `provider`, `policy`,
  `adjuster`, `policyholder`, optional `receipt`. Approve takes `payment_id`,
  `reimbursed_amount`, `percentage_reimbursed`, `bank_account`. Reject has no
  body. The caller supplies `claim_id` / `payment_id` (the schema has no
  AUTO_INCREMENT). Success returns the updated claim (201 for file, 200 otherwise).
- **MySQL errors become clean JSON** (`{"error", "message", "mysql_errno"}`)
  instead of a 500:
  - 1644 (trigger SIGNAL SQLSTATE 45000) returns 422 `business_rule_violation`
    with the trigger's own message.
  - 1062 duplicate key returns 409.
  - 1452 FK, 3819 CHECK, and 1048/1264/1292/1366/1406 bad values return 400.
  - Unknown database errors still raise (500).
  - Bad request bodies get DRF's 400 field errors.
- **Explicit ROLLBACK on error.** Each procedure runs its own
  `START TRANSACTION`, which implicitly commits any outer transaction, so
  Django's `transaction.atomic()` cannot protect it. If a statement fails partway
  (e.g. sp_ApproveClaim's Payout INSERT succeeds but its UPDATE fails), the
  procedure exits with its transaction open, so the wrapper ROLLBACKs.
- **API-side guard on approve/reject: the claim must exist (404) and be
  Pending (409).** Why: the procedures do not check this themselves.
  `sp_ApproveClaim` on a missing ClaimID would INSERT and COMMIT an orphan
  Payout (its UPDATE matches 0 rows). Re-approving would create a second
  payout and orphan the first. `sp_RejectClaim` would reject an Approved
  claim while leaving its payout linked. The guard is check-then-call, so it
  is not atomic under concurrent requests. **The proper fix is to move these
  checks into the procedures as SIGNALs (a schema.sql change, not made).**
- Claim URLs only match numeric IDs (`/api/claims/abc/...` returns 404, not a 500).
- **Triggers are not reachable through these three endpoints:** sp_ApproveClaim
  always links a payout, and no endpoint inserts PolicyHolders/Adjusters. The
  error path was verified by sending trigger-firing SQL through the same
  `run_write` wrapper. All three triggers returned 422 with their messages, and
  nothing was written.
- Verified on the dev server against the seeded data:
  - Filed claim 8004 (201, Pending, SubmissionDate = today).
  - Approved 8003 (200, Approved, payout 7003 created).
  - Rejected 8004 (200).
  - Error cases: re-approve 8003 returns 409; reject or approve of 9999 returns
    404 with no orphan payout; duplicate ClaimID returns 409; unknown provider
    returns 400; negative total returns 400 (CHECK); missing fields return 400;
    approve at 150% returns 400 (CHECK) and reusing PaymentID 7001 returns 409.
    After both failures, claim 8005 was still Pending and no payout was created.
  - Not demonstrated: a failure in sp_ApproveClaim's UPDATE *after* its INSERT
    succeeded. No input reaches that state today; the ROLLBACK covers it by
    design.
  - Database reset with seed.sql afterwards; seeded state confirmed.
- schema.sql not changed.
- Revert: delete `claims/procedures.py`; remove the input serializers and the
  `file`/`approve`/`reject` actions from `claims/serializers.py` and
  `claims/views.py`.

---

## 2026-12-02 - Read-only REST API (DRF) over the core tables

- **Added** `claims/serializers.py`, read-only viewsets in `claims/views.py`,
  `claims/urls.py` (DefaultRouter), and mounted it at `/api/` in `config/urls.py`.
- Endpoints (list + detail, GET only; POST/PUT/DELETE return 405):

  | URL | Table | Lookup |
  |---|---|---|
  | `/api/endusers/` | EndUser | EndUserID |
  | `/api/policyholders/` | PolicyHolder | CertificateID |
  | `/api/adjusters/` | Adjuster | EmployeeID |
  | `/api/policies/` | InsurancePolicy | PolicyID |
  | `/api/benefits/` | Benefits | BenefitsID |
  | `/api/providers/` | ServiceProvider | ProviderID |
  | `/api/payouts/` | Payout | PaymentID |
  | `/api/claims/` | Claim | ClaimID |
  | `/api/claim-documents/` | ClaimDocument | ClaimID |

- **Readable FK names in JSON** while models keep inspectdb names:
  `enduserid -> enduser`, `certificateid -> policyholder`,
  `employeeid -> adjuster`, `policyid -> policy`, `providerid -> provider`,
  `paymentid -> payout`, `accountid -> bank_account`, `claimid -> claim`
  (ClaimDocument). Each FK is the referenced ID, read from the raw `_id`
  column, so serializing does not query the related table.
- `familycoverage` and `complyagreement` (MySQL BOOLEAN = TINYINT(1),
  IntegerField in the models) are serialized as JSON `true`/`false`.
- Non-FK field names are still inspectdb's lowercase names (`claimstatus`,
  `submissiondate`, ...).
- **settings.py:** added `rest_framework` to `INSTALLED_APPS`, and a
  `REST_FRAMEWORK` block with no authentication classes, `AllowAny`, and
  `UNAUTHENTICATED_USER = None`. Why: Django's auth/session tables do not
  exist (we never migrate), so DRF's default SessionAuthentication would query
  the missing `django_session` table whenever a browser sent a session cookie.
  Revisit when authentication is designed. **Until then every endpoint is
  public.**
- Models still unmanaged; writes still go through stored procedures (later stage).
- Verified with the dev server: all 9 list endpoints return the seeded rows
  (5, 3, 2, 3, 4, 3, 2, 3, 3); one detail URL per resource returns 200;
  `/api/claims/9999/` returns 404; `POST /api/claims/` returns 405; the
  browsable HTML API renders, even with a stale session cookie.
- Revert: delete `claims/serializers.py` and `claims/urls.py`, restore
  `claims/views.py`, and remove the `api/` route and `REST_FRAMEWORK` settings.

---

## 2026-12-02 - seed.sql: claim 8003 is now a genuine Pending claim

- **Changed in `seed.sql`:** payout 7003 is no longer created, and claim 8003
  is inserted with `PaymentID NULL` (still `Pending`). Claims 8001 and 8002
  are unchanged: Approved, with payouts 7001 and 7002.
- Why: GPR3 linked Pending claim 8003 to payout 7003. That is the same
  contradiction that led us to make `Claim.PaymentID` nullable. It made
  `vw_MemberReimbursementTotals` credit Tiffany Okura with 90.00 reimbursed for
  an unapproved claim, and it left no Pending, unpaid claim for
  `sp_ApproveClaim` to approve in the demo. This supersedes the
  "PaymentIDs kept exactly as submitted" note in the entry below.
- Deviation from GPR3: this sample data no longer matches the submitted GPR3
  document for payout 7003 and claim 8003; update the GPR3 doc if it is
  resubmitted.
- Verified after re-running seed.sql: Payout has 2 rows (7001, 7002); 8003 has
  `PaymentID NULL`; `vw_ClaimsByStatus` shows Approved (2, 450.00) and Pending
  (1, 90.00); `vw_MemberReimbursementTotals` shows Tiffany Okura with 1 claim
  and 0.00 reimbursed (Siddharth 240.00, Brian 105.00 unchanged);
  `vw_ClaimSummary` still lists all 3 claims.
- Demo check: `CALL sp_ApproveClaim(8003, 7003, 81.00, 90.00, 2003)` approved
  the claim, created payout 7003 and raised Tiffany's total to 81.00. The
  database was then re-seeded back to Pending. Note: the procedure COMMITs
  itself, so re-run seed.sql to reset after each demo. After approval,
  `vw_ClaimsByStatus` has no Pending row at all, because the view only lists
  statuses that have claims.
- Revert: restore the `(7003, 90.00, 100.00, '2026-04-01', 2003)` payout row
  and set 8003's PaymentID back to 7003.

---

## 2026-12-02 - seed.sql: GPR3 sample data loaded

- **Added `seed.sql`** (project root) with the GPR3 sample data, so the read
  API has rows to return. Run after schema.sql: `mysql -u root -p < seed.sql`.
- Source: the sample INSERTs in GPR3-Group12. Checked identical across
  `groupReport3.sql` and both GPR3 PDF copies.
- Adapted to the current schema:
  - `ClaimnantName` -> `ClaimantName`.
  - `Claim.PaymentID` values kept exactly as submitted. **Claim 8003 is still
    `Pending` but linked to payout 7003**, as in GPR3. No trigger rejects it
    (only Approved-without-payout is blocked). Side effect:
    `vw_MemberReimbursementTotals` counts 90.00 as reimbursed to Tiffany Okura
    for a claim that is not yet approved. To get a clean Pending sample claim,
    set 8003's `PaymentID` to `NULL` and drop payout 7003.
  - GPR3's section 4 example UPDATE/DELETE statements left out: they are
    demonstrations (they approve 8003 and delete rows), not seed data.
- Inserted in dependency order: EndUser, then a **disjoint** ISA split
  (PolicyHolders = EndUsers 1-3, Adjusters = 4-5, no overlap, so the two
  ISA triggers accept every row), then the remaining tables, Payout before Claim,
  ClaimDocument last.
- Re-runnable: it deletes all rows (children first) and reloads inside one
  transaction. **Running it wipes any other data you have added.**
- Verified: all 13 tables have rows (EndUser 5, PolicyHolder 3, Adjuster 2,
  Beneficiary 4, BankAccount 3, PremiumPayment 4, InsurancePolicy 3,
  Benefits 4, ServiceProvider 3, ProvidesService 4, Payout 3, Claim 3,
  ClaimDocument 3); all four views return data (vw_ClaimSummary 3,
  vw_MemberReimbursementTotals 3, vw_ClaimsByStatus 2, vw_AdjusterWorkload 2);
  0 EndUsers in both roles; a second run produced identical counts.
- schema.sql not changed.
- Revert: delete `seed.sql`; to empty the database, re-run schema.sql.

---

## 2026-12-02 - Django connected to MySQL; unmanaged models generated

### Django downgraded 6.1.4 -> 5.2.20 LTS
- Why: Django 6.0+ requires MySQL 8.4+, and our server is MySQL 8.0.46. The
  connection failed with `NotSupportedError: MySQL 8.4 or later is required`.
  Django 5.2 LTS supports MySQL 8.0, still has `CompositePrimaryKey`, and is
  supported until April 2028. Chosen over upgrading MySQL so no group member
  has to reinstall the database. `requirements.txt` re-pinned.
- Revert: upgrade MySQL to 8.4, then `pip install "django>=6.1"`.

### settings.py
- `load_dotenv(BASE_DIR / '.env')` at the top; `DATABASES` now points at
  MySQL `Group12_InsuranceDB` on `localhost:3306` as `root`, password read from
  `os.environ.get("DJANGO_DB_PASSWORD")` (never hardcoded), charset `utf8mb4`.
- Added `claims` to `INSTALLED_APPS`.

### Connection check (no migrate)
- Read-only queries through Django's connection saw 13 tables, 4 views,
  3 procedures, 4 triggers, and **no** `django_*`/`auth_*` tables, so no
  migration has ever touched the database. `manage.py check`: no issues.

### claims/models.py generated by `inspectdb`
- 13 models, all `managed = False`, every column mapped with `db_column` to the
  exact MySQL name (e.g. `ClaimantName`).
- **Fixed:** inspectdb emitted `CompositePrimaryKey` for Beneficiary,
  PremiumPayment and ProvidesService but passed the DB column names
  (`'CertificateID', 'FullName'`) instead of the model field names
  (`'certificateid', 'fullname'`), which Django requires. Corrected by hand on
  all three. Verified: composite-pk lookups execute as
  `WHERE (col1, col2) = (...)` against MySQL.
- Note: table names came out lowercase (`claim`, `enduser`, ...) because MySQL on
  Windows uses `lower_case_table_names=1`. On macOS/Linux MySQL the tables keep
  the case from schema.sql, so `db_table` values would need to match that case.
- Re-sync: whenever schema.sql changes, re-run inspectdb, re-apply the three
  composite-key fixes, and diff against the current models.py.

---

## 2026-12-02 - Django project scaffolded (no DB wiring yet)

- Created a Python 3.12 virtual environment in `venv/` (git-ignored).
  Note: the `python` on PATH is MSYS2's, which builds a POSIX-layout venv that
  cannot install Windows wheels; the venv was built with `py -3.12` instead.
- Installed Django 6.1.4, djangorestframework 3.18.3, django-cors-headers 4.9.0,
  python-dotenv 1.2.4, and **mysqlclient 2.3.2** (prebuilt Windows wheel, so the
  pymysql fallback was not needed). Pinned in `requirements.txt`.
- Ran `django-admin startproject config .` and `manage.py startapp claims`.
- Confirmed `runserver` boots and serves `/` (HTTP 200), then stopped it.
- **`migrate` was deliberately NOT run**: Django does not own the schema.
  `settings.py` is still the stock default (SQLite, generated SECRET_KEY);
  wiring it to MySQL via `DJANGO_DB_PASSWORD`, adding the apps, and moving the
  secret key to `.env` is the next stage.
- Why: establish the Django side before generating unmanaged models with
  `inspectdb`. Revert: delete `config/`, `claims/`, `manage.py`,
  `requirements.txt`, and `venv/`.

---

## 2026-12-02 - schema.sql rebuilt to be SQL-first (from submitted GPR3 DDL)

Baseline: the DDL submitted in GPR3-Group12. All changes below are deltas from that.

### Structural changes to the submitted schema
- **`Claim.PaymentID` changed from `NOT NULL` to `NULL`.**
  Why: a claim is filed and sits `Pending` before any payout exists; a mandatory
  payout FK forced a fake payout on every pending claim (your own sample row 8003
  showed this contradiction). Revert: change `PaymentID INT NULL` back to `NOT NULL`
  in the `Claim` table.
- **Column `ClaimnantName` renamed to `ClaimantName` (spelling fix).**
  Why: typo in the submitted DDL. Note: your GPR3 document and any teammate code
  referencing the old spelling must be updated too. Revert: rename back.

### Added constraints (new, not in submitted DDL)
- `UNIQUE (Email)` on `EndUser`.
- `UNIQUE (EndUserID)` on `PolicyHolder` and `Adjuster` (enforces true 1:1 ISA).
- `CHECK` constraints: non-negative amounts on `PremiumPayment`, `Benefits`,
  `Payout`, `Claim`; `PercentageReimbursed` between 0 and 100; `ClaimStatus`
  restricted to `('Pending','Approved','Rejected','Closed')`.
  Note: requires MySQL 8.0.16+. On older MySQL these are parsed but ignored.

### Added engine/charset
- `ENGINE=InnoDB` and `utf8mb4` made explicit on every table (InnoDB is what
  enforces the foreign keys; without it they are ignored).

### Added SQL objects (new - this is the SQL-course content)
- **Indexes:** `idx_claim_status`, `idx_claim_submitdate`, `idx_payout_paymentdate`.
- **Views:** `vw_ClaimSummary`, `vw_MemberReimbursementTotals`,
  `vw_ClaimsByStatus`, `vw_AdjusterWorkload`.
- **Stored procedures:** `sp_FileClaim`, `sp_ApproveClaim`, `sp_RejectClaim`.
- **Triggers:** `trg_policyholder_not_adjuster` and `trg_adjuster_not_policyholder`
  (disjoint ISA rule); `trg_claim_approved_needs_payout_ins` /
  `_upd` (no Approved claim without a payout).

### Architecture decision
- schema.sql is now the single source of truth. Django will use **unmanaged
  models (`managed = False`)** and raw SQL / stored procedures / views, rather
  than owning the schema through migrations. Reason: Django migrations cannot
  reproduce views, stored procedures, or triggers, and this is a SQL course.
  Trade-off: no Django migration history; schema changes mean editing schema.sql
  and re-running it, and keeping the unmanaged models in sync by hand.

### Not changed (left faithful to submission on purpose)
- All primary keys remain explicit `INT` (no `AUTO_INCREMENT`), so the sample
  data loads with its original IDs.
- All table and column names otherwise unchanged.
- Composite primary keys (`Beneficiary`, `PremiumPayment`, `ProvidesService`) kept.
