# Claimsflow API reference

For anyone calling the API directly (the web app already does all of this).
All paths start with `http://localhost:8000`. Setup and logins are in the
[README](../README.md).

- [Authentication (token flow)](#authentication-token-flow)
- [Who am I: `/api/me/`](#who-am-i-apime)
- [Endpoints](#endpoints)
- [JSON conventions](#json-conventions)
- [Resources (response fields)](#resources-response-fields)
- [Claim workflow: file, approve, reject](#claim-workflow-file-approve-reject)
- [Next-ID helper](#next-id-helper)
- [Errors](#errors)

---

## Authentication (token flow)

Every endpoint requires a token, except getting one.

**1. Log in: get a token**

```http
POST /api/auth/token/
Content-Type: application/json

{"username": "siddharth", "password": "claimsflow-member-dev"}
```

```json
200 {"token": "fd64b9994762218db8c32baf8356b8888c7c76ef"}
400 {"non_field_errors": ["Unable to log in with provided credentials."]}
```

**2. Send it on every request**

```http
Authorization: Token fd64b9994762218db8c32baf8356b8888c7c76ef
```

The word is `Token`, not `Bearer`.

```js
const res = await fetch("http://localhost:8000/api/auth/token/", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username, password }),
});
const { token } = await res.json();

const claims = await fetch("http://localhost:8000/api/claims/", {
  headers: { Authorization: `Token ${token}` },
}).then((r) => r.json());
```

- A missing or invalid token returns **401**.
- Tokens don't expire, and there is no logout endpoint. To log out, delete
  the token on the client.
- **CORS** allows `http://localhost:3000` and `http://localhost:5173`.
  Open your dev server at `localhost`, not `127.0.0.1`: the browser treats
  those as different origins, and `127.0.0.1:5173` will be blocked.

---

## Who am I: `/api/me/`

Call this right after login to decide which UI to show and to get the
user's own IDs.

```http
GET /api/me/
Authorization: Token <any token>
```

```json
200 {"username": "siddharth", "role": "member", "enduserid": 1, "certificateid": 1001,
     "employeeid": null, "fullname": "Siddharth Engineer", "email": "siddharth@example.com"}

200 {"username": "amrita", "role": "adjuster", "enduserid": 4, "certificateid": null,
     "employeeid": 5001, "fullname": "Amrita Singh", "email": "amrita@example.com"}
```

- `role` is `"member"`, `"adjuster"`, or `null` for a login that isn't linked
  to anyone in the insurance database (e.g. an admin account). Show a
  "no access" screen for `null`.
- `certificateid` is only set for members, and `employeeid` only for adjusters.
- A member's own policies are those in `/api/policies/` where
  `policyholder == certificateid`.
- It only ever returns the caller's own information.

---

## Endpoints

All paths start with `http://localhost:8000`. "Read" means GET list
(`/api/x/`) and GET one (`/api/x/{id}/`).

| Method | Path                                                        | member                 | adjuster                    | Notes                                                                                                                                                                        |
| ------ | ----------------------------------------------------------- | ---------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/auth/token/`                                          | ✅                     | ✅                          | No token needed. See [above](#authentication-token-flow).                                                                                                                    |
| GET    | `/api/me/`                                                  | ✅                     | ✅                          | The caller's role and IDs. See [Who am I](#who-am-i-apime).                                                                                                                  |
| GET    | `/api/next-ids/`                                            | ✅                     | ✅                          | Next free `claim_id` / `payment_id`. See [Next-ID helper](#next-id-helper).                                                                                                  |
| GET    | `/api/claims/`, `/api/claims/{id}/`                         | ✅ **own claims only** | ✅ **assigned claims only** | Asking for a claim outside your scope gets 404. An adjuster's claims are the ones whose `employeeid` is theirs.                                                              |
| POST   | `/api/claims/file/`                                         | ✅                     | ❌ 403                      | Files a claim as the logged-in member.                                                                                                                                       |
| POST   | `/api/claims/{id}/approve/`                                 | ❌ 403                 | ✅ assigned only            | Creates the payout and sets status `Approved`. Another adjuster's claim gets 403 `claim_not_assigned`.                                                                       |
| POST   | `/api/claims/{id}/reject/`                                  | ❌ 403                 | ✅ assigned only            | Sets status `Rejected`. No body. Another adjuster's claim gets 403 `claim_not_assigned`.                                                                                     |
| GET    | `/api/policies/`, `/api/policies/{id}/`                     | ✅                     | ✅                          | All policies (members see everyone's: filter by `policyholder`).                                                                                                             |
| GET    | `/api/benefits/`, `/api/benefits/{id}/`                     | ✅                     | ✅                          |                                                                                                                                                                              |
| GET    | `/api/providers/`, `/api/providers/{id}/`                   | ✅                     | ✅                          |                                                                                                                                                                              |
| GET    | `/api/payouts/`, `/api/payouts/{id}/`                       | ❌ 403                 | ✅ **assigned claims only** | Only payouts of claims assigned to you; any other gets 404.                                                                                                                  |
| GET    | `/api/bank-accounts/`, `/api/bank-accounts/{id}/`           | ❌ 403                 | ✅ **assigned claims only** | Only accounts of policyholders with a claim assigned to you. Filters: `?claim=8003` (404 if that claim isn't assigned to you) or `?policyholder=1003`. For the approve form. |
| GET    | `/api/claim-documents/`, `/api/claim-documents/{claim_id}/` | ❌ 403                 | ✅ **assigned claims only** | Only documents of claims assigned to you; any other gets 404.                                                                                                                |
| GET    | `/api/endusers/`, `/api/endusers/{id}/`                     | ❌ 403                 | ✅                          |                                                                                                                                                                              |
| GET    | `/api/policyholders/`, `/api/policyholders/{id}/`           | ❌ 403                 | ✅                          |                                                                                                                                                                              |
| GET    | `/api/adjusters/`, `/api/adjusters/{id}/`                   | ❌ 403                 | ✅                          |                                                                                                                                                                              |

- No token at all returns **401** everywhere.
- Methods not listed (PUT/PATCH/DELETE, or POST to read-only lists) return
  **405**, or 403 first if your role can't use that endpoint at all.
- Lists are **not paginated**: you get a plain JSON array, sorted by ID.

---

## JSON conventions

- **Field names** are the database column names, lowercased with no separators:
  `claimstatus`, `submissiondate`, `claimantname`.
- **Links to other records** use readable names and hold the other record's ID:
  `policyholder`, `policy`, `adjuster`, `provider`, `payout`, `bank_account`,
  `enduser`, `claim`.
- **Money and percentages are strings**, e.g. `"300.00"`, so no float rounding.
  Send them as strings too.
- **Dates** are `"YYYY-MM-DD"`.
- **`familycoverage` and `complyagreement`** are `true`/`false`.
- **Missing values** are `null`. For example, a Pending claim has `"payout": null`.
- **Claim status** is one of `"Pending"`, `"Approved"`, `"Rejected"`, `"Closed"`.

---

## Resources (response fields)

**Claim** (`/api/claims/`)

```json
{
  "claimid": 8003,
  "submissiondate": "2026-03-28",
  "servicedate": "2026-03-25",
  "claimstatus": "Pending",
  "submittedtotal": "90.00",
  "claimantname": "Tiffany Okura",
  "payout": null,
  "payout_details": null,
  "provider": 6003,
  "policy": 3003,
  "adjuster": 5001,
  "policyholder": 1003
}
```

`payout_details` lets a member see what they were paid on their **own**
claims. It's filled in only when the logged-in user is the member who owns
the claim and the claim has a payout:

```json
"payout_details": {"reimbursedamount": "240.00", "percentagereimbursed": "80.00",
                   "paymentdate": "2026-03-10"}
```

It's `null` for Pending claims and always `null` for adjusters, who read
payouts from `/api/payouts/`. It never includes the bank account. Members
still can't use `/api/payouts/` (403).

**Policy** (`/api/policies/`)

```json
{
  "policyid": 3001,
  "description": "Standard Health Plan",
  "effectiveperiod": "2026-01-01 to 2026-12-31",
  "familycoverage": true,
  "policyholder": 1001
}
```

**Benefit** (`/api/benefits/`)

```json
{
  "benefitsid": 4001,
  "benefitcoverage": "80.00",
  "benefittype": "Prescription Drugs",
  "policy": 3001
}
```

**Provider** (`/api/providers/`)

```json
{
  "providerid": 6001,
  "name": "Calgary General Hospital",
  "complyagreement": true
}
```

**Payout** (`/api/payouts/`)

```json
{
  "paymentid": 7001,
  "reimbursedamount": "240.00",
  "percentagereimbursed": "80.00",
  "paymentdate": "2026-03-10",
  "bank_account": 2001
}
```

**Bank account** (`/api/bank-accounts/`, adjusters only)

```json
{
  "accountid": 2003,
  "institutionnumber": "001",
  "transfernumber": "34567",
  "policyholder": 1003
}
```

- `?claim=8003`: the accounts of that claim's policyholder. This is what the
  approve form needs.
- `?policyholder=1003`: that policyholder's accounts.
- Both return a **list**. A policyholder can have more than one account, so
  let the adjuster pick if there are several.
- `?claim=` for a claim that isn't assigned to you, or doesn't exist, returns
  **404**. A policyholder with no claims in your queue gives `[]`. A
  non-numeric filter returns 400.

**Claim document** (`/api/claim-documents/`, one per claim, looked up by claim ID)

```json
{
  "claim": 8001,
  "healthcard": "HC-1001",
  "testresults": "Bloodwork normal",
  "receipt": "RCPT-9001",
  "diagnosisreport": "Routine checkup",
  "prescription": "RX-5001"
}
```

**EndUser / PolicyHolder / Adjuster**

```json
{"enduserid": 1, "email": "siddharth@example.com", "fullname": "Siddharth Engineer",
 "phonenumber": "403-555-0101", "dateofbirth": "2004-03-15"}
{"certificateid": 1001, "gender": "Male", "enduser": 1}
{"employeeid": 5001, "enduser": 4}
```

### Seed data at a glance

| Claim | Member         | Policy | Provider | Adjuster | Status      | Payout |
| ----- | -------------- | ------ | -------- | -------- | ----------- | ------ |
| 8001  | 1001 Siddharth | 3001   | 6001     | 5001     | Approved    | 7001   |
| 8002  | 1002 Brian     | 3002   | 6002     | 5002     | Approved    | 7002   |
| 8003  | 1003 Tiffany   | 3003   | 6003     | 5001     | **Pending** | none   |

Which providers serve which policy: 3001 has 6001 and 6002; 3002 has 6002;
3003 has 6003. Bank accounts: 1001 → 2001, 1002 → 2002, 1003 → 2003.

---

## Claim workflow: file, approve, reject

Each of these calls a stored procedure in MySQL, which checks the business
rules itself. Success returns the updated **Claim** object.

### File a claim (member)

Get a free ID from [`/api/next-ids/`](#next-id-helper) first.

```http
POST /api/claims/file/
Authorization: Token <member token>

{"claim_id": 8004, "service_date": "2026-11-28", "submitted_total": "120.00",
 "claimant_name": "Siddharth Engineer", "policy": 3001, "provider": 6001,
 "receipt": "RCPT-9004"}
```

| Field             | Required | Notes                                                          |
| ----------------- | -------- | -------------------------------------------------------------- |
| `claim_id`        | yes      | From `/api/next-ids/`.                                         |
| `service_date`    | yes      | `YYYY-MM-DD`                                                   |
| `submitted_total` | yes      | String, ≥ 0                                                    |
| `claimant_name`   | yes      | ≤ 100 chars. Can be a beneficiary's name.                      |
| `policy`          | yes      | Must be **the member's own** policy.                           |
| `provider`        | yes      | Must **serve that policy**.                                    |
| `receipt`         | no       | ≤ 255 chars                                                    |
| `policyholder`    | no       | Filled in from the login. Sending a different one returns 403. |

**Don't send `adjuster`.** The API assigns the claim itself: it picks the
adjuster with the fewest Pending claims right now (ties go to the lower
EmployeeID), then calls `sp_FileClaim`. Sending an `adjuster` returns 400.
Members never see or choose adjusters, and `/api/adjusters/` stays
adjuster-only.

The response is **201** with the new claim (`"claimstatus": "Pending"`,
`"payout": null`, `submissiondate` = today). The `adjuster` field shows who
it was assigned to.

### Approve a claim (adjuster)

```http
POST /api/claims/8003/approve/
Authorization: Token <adjuster token>

{"payment_id": 7003, "reimbursed_amount": "81.00",
 "percentage_reimbursed": "90.00", "bank_account": 2003}
```

All four fields are required.

- `payment_id` comes from `/api/next-ids/`.
- `percentage_reimbursed` must be between 0 and 100.
- `bank_account` is the claimant's bank account ID, from
  `GET /api/bank-accounts/?claim=8003`.

Approve form, step by step:

1. `GET /api/next-ids/` gives `payment_id`.
2. `GET /api/bank-accounts/?claim={id}` gives `accountid` (use it as
   `bank_account`; let the adjuster choose if there's more than one).
3. The adjuster enters the amount and percentage.
4. `POST /api/claims/{id}/approve/`.

The response is **200** with `"claimstatus": "Approved"` and `"payout": 7003`.
Only **Pending** claims can be approved.

### Reject a claim (adjuster)

```http
POST /api/claims/8003/reject/
Authorization: Token <adjuster token>
```

No body. The response is **200** with `"claimstatus": "Rejected"`. Only
**Pending** claims can be rejected.

> Approving or rejecting changes the database for real. Run `seed.sql` to put
> claim 8003 back to Pending before the next demo.

---

## Next-ID helper

The database uses plain integer IDs that the caller must supply. Use this so
users never type an ID.

```http
GET /api/next-ids/
Authorization: Token <member or adjuster token>
```

```json
200 {"claim_id": 8004, "payment_id": 7003}
```

Fetch it **right before** filing or approving. It returns the current
highest ID + 1, so two people submitting at the same moment can get the same
number. The second one then gets **409 `duplicate_key`**. Handle that by
fetching a new ID and retrying once.

---

## Errors

There are two error shapes:

```json
{ "detail": "Only adjusters can do this." }
```

This one comes from Django REST Framework: login, permissions, not found, wrong method.

```json
{
  "error": "claim_not_pending",
  "message": "Claim 8003 is not Pending (current status: Approved) and cannot be approved.",
  "mysql_errno": 45002
}
```

This one comes from the **database**. Branch on `error`. `message` is readable
and safe to show users.

Validation errors on request bodies list each bad field:

```json
400 {"service_date": ["This field is required."], "policy": ["A valid integer is required."]}
```

| Status | `error` / shape                  | When                                                                                                                                                      |
| ------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `{field: [messages]}`            | Missing or badly formatted fields in the body                                                                                                             |
| 400    | `invalid_reference`              | Policy, provider, adjuster or bank account doesn't exist                                                                                                  |
| 400    | `provider_not_serving_policy`    | The provider doesn't serve that policy                                                                                                                    |
| 400    | `check_constraint_violated`      | Negative amount, percentage outside 0–100                                                                                                                 |
| 400    | `invalid_value`, `missing_value` | Value too long, out of range, or null                                                                                                                     |
| 401    | `{"detail": ...}`                | No token, or an invalid token                                                                                                                             |
| 403    | `{"detail": ...}`                | Wrong role for this endpoint                                                                                                                              |
| 403    | `policy_not_owned`               | A member filing on a policy that isn't theirs                                                                                                             |
| 403    | `claim_not_assigned`             | An adjuster approving/rejecting a claim assigned to another adjuster                                                                                      |
| 404    | `{"detail": ...}`                | No such record, or a record outside your scope (another member's claim, or a claim, payout, document or bank account not tied to a claim assigned to you) |
| 404    | `claim_not_found`                | Approve/reject on a claim that doesn't exist                                                                                                              |
| 405    | `{"detail": ...}`                | Method not allowed                                                                                                                                        |
| 409    | `claim_not_pending`              | Approve/reject on a claim that isn't Pending                                                                                                              |
| 409    | `duplicate_key`                  | That `claim_id` / `payment_id` is already taken: fetch a new one                                                                                          |
| 503    | `no_adjuster_available`          | Filing a claim when the database has no adjusters at all                                                                                                  |
| 422    | `business_rule_violation`        | A database trigger refused the change (not reachable via current endpoints)                                                                               |
