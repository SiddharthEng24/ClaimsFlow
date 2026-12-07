# Claimsflow: Database change log

CPSC 471, Group 12: Siddharth Engineer, Brian Chhan, Tiffany Okura.

This log records changes to the **database**, newest first:

- the schema (`schema.sql`)
- the sample data (`seed.sql`)
- the SQL the application runs

Each entry gives what changed, why, and how to undo it. The baseline is the
DDL and sample data we submitted in GPR3 (the last entry).

The web interface and the API are summarised in one line each under
[Application changes](#application-changes-summary). Their full history is in
`git log`, and the detailed version of this file is in commit `1896390`.

The complete current SQL is in
[`docs/SQL_STATEMENTS.md`](docs/SQL_STATEMENTS.md).

**After any `schema.sql` change, rebuild the database:**

```
schema.sql -> python manage.py migrate -> seed.sql -> python manage.py create_test_users
```

`schema.sql` drops the whole database, logins included. If only `seed.sql`
changed, re-running `seed.sql` is enough.

---

## 2026-12-06 - Adjusters only read rows tied to claims assigned to them

No schema change. These are the queries the application runs.

An adjuster's reads are now limited to claims where `Claim.EmployeeID` is that
adjuster. Before this, every adjuster could read every claim, payout, document
and bank account.

```sql
-- Their claims
SELECT ... FROM Claim WHERE EmployeeID = ? ORDER BY ClaimID;

-- Documents of those claims
SELECT ... FROM ClaimDocument
WHERE ClaimID IN (SELECT ClaimID FROM Claim WHERE EmployeeID = ?);

-- Payouts of those claims
SELECT ... FROM Payout
WHERE PaymentID IN (SELECT PaymentID FROM Claim
                    WHERE EmployeeID = ? AND PaymentID IS NOT NULL);

-- Bank accounts of the policyholders on those claims
SELECT ... FROM BankAccount
WHERE CertificateID IN (SELECT CertificateID FROM Claim WHERE EmployeeID = ?);
```

- **Before approving or rejecting:** the application first runs
  `SELECT EmployeeID FROM Claim WHERE ClaimID = ?`. If the claim belongs to
  another adjuster, it refuses and never calls the procedure.
- **Claims that don't exist** still reach `sp_ApproveClaim` /
  `sp_RejectClaim`, which raise 45001.
- **Bank accounts are reached through the policyholder.** A policyholder with
  claims under two adjusters has their accounts visible to both.
- **Verified:**
  - Adjuster 5001 sees claims 8001 and 8003, accounts 2001 and 2003, and
    payout 7001. Claim 8002 and its account, document and payout are refused.
  - Adjuster 5002 sees only 8002, account 2002 and payout 7002.
- **To revert:** drop the `EmployeeID` filters from the read queries in
  `claims/views.py`.

## 2026-12-06 - Claims are assigned to the least-loaded adjuster

No schema change, and `sp_FileClaim` is unchanged. Members no longer choose an
adjuster. Before calling `sp_FileClaim`, the application picks one with this
query:

```sql
SELECT   a.EmployeeID
FROM     Adjuster a
LEFT JOIN Claim c
       ON c.EmployeeID = a.EmployeeID
      AND c.ClaimStatus = 'Pending'
GROUP BY a.EmployeeID
ORDER BY COUNT(c.ClaimID) ASC, a.EmployeeID ASC
LIMIT 1;
```

- **How the query works:**
  - The `LEFT JOIN` keeps adjusters with no claims, counted as 0.
  - The `Pending` condition sits in the `ON` clause, not in `WHERE`. In
    `WHERE` it would drop every adjuster with no pending claims, and those
    are exactly the ones we want to pick.
  - Ties go to the lowest `EmployeeID`.
- **Not locked:** two claims filed at the same instant can land on the same
  adjuster. That only unbalances the load by one.
- **Verified with seed data:** 5001 had 1 pending claim and 5002 had 0.
  - The next claim went to 5002.
  - The one after that (now tied 1–1) went to 5001.
  - With no claims at all, the query still returns an adjuster. This was
    tested inside a transaction that was rolled back.
- **To revert:** pass a member-chosen `EmployeeID` to `sp_FileClaim` again.

## 2026-12-06 - Members can see the payout on their own claims

No schema change. A member's claim list now joins the payout, so the app can
show the amount reimbursed:

```sql
SELECT    c.*, p.ReimbursedAmount, p.PercentageReimbursed, p.PaymentDate
FROM      Claim c
LEFT JOIN Payout p ON c.PaymentID = p.PaymentID
WHERE     c.CertificateID = ?
ORDER BY  c.ClaimID;
```

- **Why `LEFT JOIN`:** Pending claims have no payout, and they must still be
  listed.
- **Privacy:** the bank account is not shown to members, and the `Payout`
  table itself stays adjuster-only.
- **Verified:** Siddharth's claim 8001 shows $240.00 at 80.00%, paid
  2026-03-10. He still can't see Brian's claim 8002.

## 2026-12-02 - Next free ID helper

No schema change. The tables have no `AUTO_INCREMENT`, because the GPR3 IDs
were kept as submitted. So before filing or approving, the application fetches
the next free IDs:

```sql
SELECT (SELECT COALESCE(MAX(ClaimID),   8000) + 1 FROM Claim)  AS next_claim_id,
       (SELECT COALESCE(MAX(PaymentID), 7000) + 1 FROM Payout) AS next_payment_id;
```

- **`COALESCE` handles empty tables:** the first claim gets 8001, and the
  first payout gets 7001.
- **Not safe under concurrency:** two users can read the same value. The
  second `INSERT` then fails on the primary key (errno 1062), and the app
  fetches a new ID and retries once.
- **Production alternative:** a real system would use `AUTO_INCREMENT`, which
  would change the GPR3 schema.
- **Verified:** after IDs were taken, the helper returned 8005 and 7004.
  Re-using a taken ID was refused with 1062.

## 2026-12-02 - schema.sql: `sp_FileClaim` checks ownership and provider coverage

**Schema change, rebuild required.**

`sp_FileClaim` now validates before inserting anything, inside its
transaction:

| Check | Error raised |
|---|---|
| The policy exists | `SIGNAL SQLSTATE '45000'`, `MYSQL_ERRNO = 45005`, "Policy N does not exist." |
| The policy belongs to the member filing (`InsurancePolicy.CertificateID = p_CertificateID`) | 45003, "Policy N does not belong to policyholder M." The message doesn't reveal the real owner. |
| The provider serves that policy (a `ProvidesService` row for the pair) | 45004, "Provider P does not serve policy N." |

- **Why:**
  - A member could file a claim against someone else's policy. This was
    verified: it was accepted.
  - `ProvidesService` recorded which providers serve which policy, but
    nothing enforced it.
- **Ownership is checked before the provider,** so probing another person's
  policy always gives the ownership error and reveals nothing about its
  providers.
- **Verified:**
  - Each of the three cases is refused and leaves no row.
  - A direct `CALL sp_FileClaim(...)` from the mysql client is refused the
    same way, with no transaction left open.
  - A valid filing still commits.
- **Seed data:** unaffected. Every seeded claim already satisfies both rules.
- **To revert:** remove the three checks from `sp_FileClaim` and rebuild.

## 2026-12-02 - Login tables added alongside the insurance schema

No change to `schema.sql` or to any insurance table.

- **What was added:** the web app needs logins, so Django's own tables were
  created in the same database with `manage.py migrate`:
  - `auth_*`, `django_*` and `authtoken_token`
  - `claims_userprofile`, which links a login to an `EndUserID`
- **Insurance tables untouched:** every table, view, procedure and trigger
  definition, and every row count, was compared before and after `migrate`
  and found identical.
- **No foreign key from `claims_userprofile` to `EndUser`:** `seed.sql`
  deletes and re-inserts `EndUser`, and a foreign key would block that. The
  seeded `EndUserID`s are fixed, so the links survive re-seeding.
- **Roles come from the ISA tables:** a login linked to an `EndUser` that is
  in `PolicyHolder` is a member, and one in `Adjuster` is an adjuster.

  ```sql
  SELECT CertificateID FROM PolicyHolder WHERE EndUserID = ?;
  SELECT EmployeeID   FROM Adjuster     WHERE EndUserID = ?;
  ```

  The ISA triggers guarantee an `EndUser` is never both.
- **Rebuild order changed:** `schema.sql` drops the whole database, including
  these tables. A full rebuild is now:

  ```
  schema.sql -> migrate -> seed.sql -> create_test_users
  ```

  Re-running only `seed.sql` keeps the logins.

## 2026-12-02 - schema.sql: `sp_FileClaim` rolls itself back on failure

**Schema change, rebuild required.**

- **Change:** `sp_FileClaim` now has the same handler as the other two
  procedures:

  ```sql
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
      ROLLBACK;
      RESIGNAL;
  END;
  ```

- **Why:** the procedure inserts the `Claim`, then its `ClaimDocument`. Before
  this change, if the second `INSERT` failed, the procedure exited with its
  transaction still open. That held an uncommitted `Claim` row that a later
  `COMMIT` could save without its document.
- **Verified with direct `CALL`s,** checking `information_schema.INNODB_TRX`
  after each failure:
  - **Duplicate `ClaimID` (1062):** no open transaction.
  - **Unknown provider (1452):** no open transaction and no row.
  - **Partial failure** (the `Claim` insert succeeded, then the `ClaimDocument`
    insert failed; forced with a temporary trigger, dropped afterwards):
    neither row remained.
- **To revert:** remove the handler and rebuild.

## 2026-12-02 - schema.sql: `sp_ApproveClaim` / `sp_RejectClaim` check the claim first, under a lock

**Schema change, rebuild required.**

Both procedures now validate the claim inside their own transaction before
writing anything:

```sql
SELECT 1, ClaimStatus INTO v_found, v_status
FROM   Claim
WHERE  ClaimID = p_ClaimID
FOR UPDATE;                 -- lock the row until COMMIT / ROLLBACK
```

- **No row found:** `SIGNAL SQLSTATE '45000'`, `MYSQL_ERRNO = 45001`, "Claim N
  does not exist."
- **Status isn't `Pending`** (NULL included): 45002, "Claim N is not Pending
  (current status: X) ...".
- **Only after both checks pass** does approve insert the `Payout` and update
  the claim, or reject update the claim.
- **Both procedures** also got `EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK;
  RESIGNAL; END`. `sp_RejectClaim` had no transaction at all before.
- **The custom error numbers** (45001 and 45002) let the application tell "not
  found" from "not pending". They also keep both apart from the trigger
  errors, which use MySQL's default 1644.
- **Why:**
  - Approving a claim that doesn't exist committed an orphan `Payout`.
  - Approving twice created a second payout and orphaned the first.
  - Rejecting an Approved claim left its payout linked.
  - `FOR UPDATE` makes two simultaneous approvals of the same claim take
    turns: the second waits, then sees `Approved` and raises 45002.
- **Verified:**
  - Approving twice: the second attempt is refused with 45002.
  - Approving or rejecting claim 9999: refused with 45001, and no payout is
    created.
  - Approving at 150%: refused by the `CHECK` constraint, and the claim stays
    Pending.
  - **Concurrency:** two simultaneous approvals of one claim. Exactly one
    succeeded, and only one payout exists.
  - After every failure, `INNODB_TRX` showed no open transaction.
- **To revert:** restore the previous procedure bodies and rebuild.

## 2026-12-02 - Claim writes go through the stored procedures

No schema change. The application never writes to the claim tables directly.
It runs exactly one `CALL` per action, with values bound by the MySQL driver:

| Action | SQL |
|---|---|
| File a claim | `CALL sp_FileClaim(?, ?, ?, ?, ?, ?, ?, ?, ?)` |
| Approve | `CALL sp_ApproveClaim(?, ?, ?, ?, ?)` |
| Reject | `CALL sp_RejectClaim(?)` |

MySQL errors are passed back to the user with the database's own message:

| MySQL errno | Source | Meaning |
|---|---|---|
| 45001 / 45002 | approve and reject procedures | Claim not found / not Pending |
| 45003 / 45004 / 45005 | `sp_FileClaim` | Policy not owned / provider doesn't serve the policy / policy missing |
| 1644 | the 4 triggers | Business rule broken |
| 1062 | primary key | ID already taken |
| 1452 | foreign key | Referenced row doesn't exist |
| 3819 | `CHECK` | e.g. negative amount, percentage over 100 |

- **Why the procedures roll themselves back:** each one starts its own
  transaction, and in MySQL `START TRANSACTION` commits any transaction that
  was already open. So the caller can't wrap the procedure in its own
  transaction.
- **The triggers can't be reached through these three actions:**
  `sp_ApproveClaim` always links a payout, and nothing in the app inserts
  `PolicyHolder` or `Adjuster` rows. Their error path was verified by running
  trigger-firing statements directly. All three were refused with their
  messages, and nothing was written.
- **Verified with seed data:**
  - **Successes:** filed 8004, approved 8003 (creating payout 7003),
    rejected 8004.
  - **Refused:** duplicate ID, unknown provider, negative total and 150%
    coverage were each refused with the expected error.

## 2026-12-02 - Read access to the tables

No schema change. The API reads the 10 tables the app needs with plain
`SELECT`s, sorted by primary key:

- `EndUser`, `PolicyHolder`, `Adjuster`
- `InsurancePolicy`, `Benefits`, `ServiceProvider`
- `Payout`, `Claim`, `ClaimDocument`, `BankAccount`

Who may read what was decided later; see the login and adjuster entries above.

- **Verified:** every table returned its seeded rows.

## 2026-12-02 - seed.sql: claim 8003 is a genuine Pending claim

**Sample data change.**

- **What changed:** payout 7003 is no longer created, and claim 8003 is
  inserted `Pending` with `PaymentID NULL`. Claims 8001 and 8002 are
  unchanged: Approved, with payouts 7001 and 7002.
- **Why:** GPR3 linked Pending claim 8003 to payout 7003. That's the same
  contradiction that made us allow `Claim.PaymentID` to be NULL (see the
  baseline entry). It also meant:
  - `vw_MemberReimbursementTotals` credited Tiffany Okura with $90.00
    reimbursed for a claim nobody had approved.
  - There was no pending claim left to approve in the demo.
- **Verified:**
  - `vw_ClaimsByStatus` shows Approved (2 claims, $450.00) and Pending (1,
    $90.00).
  - `vw_MemberReimbursementTotals` shows Tiffany at $0.00 reimbursed.
  - `CALL sp_ApproveClaim(8003, 7003, 81.00, 90.00, 2003)` then approves it
    and raises her total to $81.00.
  - After approval, `vw_ClaimsByStatus` has no Pending row at all, because
    the view only lists statuses that have claims.
- **Deviation from GPR3:** the GPR3 document no longer matches for payout 7003
  and claim 8003.
- **To revert:** restore payout `(7003, 90.00, 100.00, '2026-04-01', 2003)` and
  set 8003's `PaymentID` back to 7003.

## 2026-12-02 - seed.sql: GPR3 sample data loaded

**New file: `seed.sql`.** Run it after `schema.sql`.

- **Source:** the sample `INSERT`s from GPR3, adapted to the revised schema:
  - `ClaimnantName` becomes `ClaimantName`.
  - GPR3's section 4 example `UPDATE` / `DELETE` statements are left out.
    They're demonstrations, not data.
- **Insert order:**
  - `EndUser` first.
  - Then a **disjoint** ISA split: PolicyHolders are EndUsers 1–3 and
    Adjusters are 4–5, so no `EndUser` is in both and both ISA triggers
    accept every row.
  - Then the remaining tables, with `Payout` before `Claim` and
    `ClaimDocument` last.
- **Re-runnable:** it deletes all rows (child tables first) and reloads them,
  all inside one transaction. **This wipes any other data.**
- **Verified:**
  - All 13 tables have rows.
  - All 4 views return data.
  - No `EndUser` has both roles.
  - A second run gives identical row counts.

## 2026-12-02 - Django connected to the database (unmanaged models)

No schema change.

- **The application never owns or alters the schema.** Its table models were
  generated from the live database with `inspectdb` and marked
  `managed = False`. Each column maps to its exact MySQL name.
- **Composite keys hand-corrected:** the composite primary keys on
  `Beneficiary`, `PremiumPayment` and `ProvidesService` were fixed by hand
  after generation. They're verified to run as
  `WHERE (col1, col2) = (...)`.
- **Django version:** Django 6 needs MySQL 8.4, so we use Django 5.2 LTS,
  which supports our MySQL 8.0. This way no group member has to reinstall the
  database.
- **Table names are lowercase** (`claim`, `enduser`) because MySQL on Windows
  stores them that way. Linux MySQL is case-sensitive by default, so there
  it needs `lower_case_table_names=1`.
- **After any `schema.sql` change,** re-run `inspectdb` and compare with the
  models.

## 2026-12-02 - Baseline: schema.sql rebuilt from the GPR3 DDL

**`schema.sql` is the single source of truth for the database.** It builds
every table, constraint, index, view, procedure and trigger. All the changes
below are relative to the DDL we submitted in GPR3.

### Changes to the submitted tables

- **`Claim.PaymentID` is now NULL-able** (it was `NOT NULL`).
  - **Why:** a claim is filed and waits as `Pending` before any payout
    exists. A required payout forced a fake payout onto every pending claim.
    Our own GPR3 sample claim 8003 showed this.
- **Column `ClaimnantName` renamed to `ClaimantName`** (a spelling fix).

### New constraints

- `UNIQUE (Email)` on `EndUser`.
- `UNIQUE (EndUserID)` on `PolicyHolder` and on `Adjuster`. Each `EndUser`
  can specialize at most once into each.
- `CHECK` constraints:
  - Amounts can't be negative on `PremiumPayment`, `Benefits`, `Payout` and
    `Claim`.
  - `PercentageReimbursed` must be between 0 and 100.
  - `ClaimStatus` must be one of `'Pending'`, `'Approved'`, `'Rejected'`,
    `'Closed'`.
  - These need MySQL 8.0.16 or later; older versions ignore them.
- `ENGINE=InnoDB` and `utf8mb4` stated on every table. InnoDB is the engine
  that enforces foreign keys.

### New SQL objects

| Kind | Objects |
|---|---|
| Indexes | `idx_claim_status`, `idx_claim_submitdate`, `idx_payout_paymentdate` |
| Views | `vw_ClaimSummary`, `vw_MemberReimbursementTotals`, `vw_ClaimsByStatus`, `vw_AdjusterWorkload` |
| Stored procedures | `sp_FileClaim`, `sp_ApproveClaim`, `sp_RejectClaim` |
| Triggers | `trg_policyholder_not_adjuster`, `trg_adjuster_not_policyholder` (disjoint ISA), `trg_claim_approved_needs_payout_ins` / `_upd` (no Approved claim without a payout) |

### Kept as submitted, on purpose

- **Explicit `INT` primary keys, with no `AUTO_INCREMENT`,** so the sample
  data loads with its original IDs.
- **The composite primary keys** on `Beneficiary`, `PremiumPayment` and
  `ProvidesService`.
- **All other table and column names.**

### Design decision

- **The database holds the business rules:** constraints, triggers and
  procedures. The application is a thin layer over it.
  - Reads are plain `SELECT`s.
  - Writes are `CALL`s to the stored procedures.
- **Why:** Django's migrations can't express views, procedures or triggers.
  They also shouldn't own a schema that this course grades as SQL.

---

## Application changes (summary)

The web app and API, which aren't graded as SQL. One line each; the details
are in `git log`.

| Date | Change |
|---|---|
| 2026-12-07 | `README.md` cut from 840 to about 250 lines, organised like the project spec: users and features, database, backend and endpoints, how to run it, user guide. The full API reference moved to `docs/API.md` and the demo script to `docs/DEMO.md`, both unchanged. |
| 2026-12-07 | `README.md` gets a short "How the backend works" section, as the TA asked: what each backend file is for, and how each app action reaches the database. |
| 2026-12-06 | `README.md` rewritten as a full setup guide, user guide and demo script. New `docs/SQL_STATEMENTS.md` for the final report. |
| 2026-12-06 | Adjuster **Review queue** screen: list of assigned claims; a review panel; approve with pre-filled coverage, amount and account; reject with a confirmation. |
| 2026-12-06 | Member **File a claim** screen: six fields, with the database's error messages shown on the right field. |
| 2026-12-06 | Member **My claims** screen: summary tiles, a claims table and status filters. |
| 2026-12-06 | React frontend set up (Vite, TypeScript): login, role-based routing, design tokens and the app shell. Mobile-friendly. |
| 2026-12-02 | `GET /api/me/` (the logged-in user's role and IDs), and a bank-account lookup for the approve form. |
| 2026-12-02 | Token login, and member/adjuster permissions derived from the ISA tables. |
| 2026-12-02 | CORS for the frontend dev server. The secret key is read from `.env`. |
| 2026-12-02 | Django project scaffolded. The DB password is read from `.env` and never committed. |
