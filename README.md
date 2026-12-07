# Claimsflow

**CPSC 471 (Database Management Systems), University of Calgary.**
Group 12: Siddharth Engineer, Brian Chhan, Tiffany Okura.

Claimsflow is a mobile-friendly web app for insurance reimbursement claims.
**Policyholders** file claims for services covered by their policy and track
them. **Adjusters** review the claims assigned to them, then approve them
(which pays the member) or reject them. The business rules are enforced in a
MySQL database through constraints, stored procedures and triggers.

**Contents**

1. [Users and features](#1-users-and-features)
2. [Database](#2-database)
3. [Backend and endpoints](#3-backend-and-endpoints)
4. [How to run it](#4-how-to-run-it)
5. [User guide](#5-user-guide)
6. [Troubleshooting](#6-troubleshooting)
7. [Known limitations](#7-known-limitations)

**More detail:**

| Document | Contents |
|---|---|
| [`docs/SQL_STATEMENTS.md`](docs/SQL_STATEMENTS.md) | All SQL, and the changes since GPR3 |
| [`docs/API.md`](docs/API.md) | The full API reference |
| [`docs/DEMO.md`](docs/DEMO.md) | The demo script |
| [`CHANGELOG.md`](CHANGELOG.md) | The database change log |

---

## 1. Users and features

| User | Can do |
|---|---|
| **Policyholder (member)** | Log in. See their claims with status and amount reimbursed. File a claim on their own policy with a covered provider. |
| **Adjuster** | Log in. See only the claims assigned to them. Review each claim's details and receipt. Approve it (setting the amount, coverage % and bank account to pay) or reject it. |

Claims are assigned automatically to the adjuster with the fewest pending
claims.

## 2. Database

**MySQL 8.0** (8.0.16 or later), database `Group12_InsuranceDB`. Everything is
built by [`schema.sql`](schema.sql); sample data is in [`seed.sql`](seed.sql).

**Tables (13):**

- **Users:**
  - `EndUser`, specialized (disjoint ISA) into `PolicyHolder` and `Adjuster`.
  - `Beneficiary`, a weak entity owned by a policyholder.
- **Money:** `BankAccount`, `PremiumPayment` (weak), and `Payout`.
- **Policies:** `InsurancePolicy`, `Benefits`, `ServiceProvider`, and
  `ProvidesService` (the M:N link between policies and providers).
- **Claims:** `Claim` and `ClaimDocument` (weak).

**Constraints:**

- Primary and foreign keys on every table, and composite primary keys on
  `Beneficiary`, `PremiumPayment` and `ProvidesService`.
- `UNIQUE` on `Email`, and on `EndUserID` in each ISA subclass.
- `CHECK`s:
  - amounts can't be negative
  - a reimbursement percentage must be from 0 to 100
  - claim status must be `Pending`, `Approved`, `Rejected` or `Closed`

| Object | Purpose |
|---|---|
| `sp_FileClaim` | Files a claim in one transaction. It refuses a policy that isn't the member's own, or a provider that doesn't serve the policy. |
| `sp_ApproveClaim` | Locks the claim row, checks the claim is Pending, creates the `Payout` and marks the claim Approved. |
| `sp_RejectClaim` | Locks the claim row, checks the claim is Pending, and marks it Rejected. |
| 4 triggers | Stop an `EndUser` from being both a policyholder and an adjuster. Stop a claim from being Approved without a payout. |
| 4 views | `vw_ClaimSummary`, `vw_MemberReimbursementTotals`, `vw_ClaimsByStatus`, `vw_AdjusterWorkload`. Reporting over several tables. |
| 3 indexes | On claim status, claim submission date and payout date. |

**Errors reach the user.** When a procedure or trigger refuses something, it
raises an error with `SIGNAL SQLSTATE '45000'`. The app shows that error's
message to the user.

The full SQL is in [`docs/SQL_STATEMENTS.md`](docs/SQL_STATEMENTS.md),
including the statements each app action runs and every change since the GPR3
submission.

## 3. Backend and endpoints

```
React web app  --HTTP/JSON-->  Django REST API  --SQL-->  MySQL
 (frontend/)                    (claims/)
```

The backend sits between the web app and the database. It checks who is
asking, sends the matching SQL, and returns the result as JSON.

| Part | What it's for |
|---|---|
| `config/settings.py` | Connects to MySQL, with the password read from `.env`. Allows requests from the web app. |
| `claims/models.py` | Describes the existing tables so they can be read. Django never creates or changes them (`managed = False`); `schema.sql` owns the schema. |
| `claims/views.py` | The endpoints. Limits each user to their own rows: a member sees only their claims, and an adjuster only the claims assigned to them. |
| `claims/procedures.py` | All writes. Each one is a single `CALL` to a stored procedure. It also turns MySQL errors into readable messages. |
| `claims/permissions.py` | Works out each user's role from the database: a login linked to a `PolicyHolder` row is a member, and one linked to an `Adjuster` row is an adjuster. |
| `claims/serializers.py` | Turns rows into JSON and checks incoming requests. |
| `frontend/` | The React web app (screens, forms, login). It has no direct database access. |

**Endpoints** (all under `http://localhost:8000/api/`):

| Endpoint | Who | What it does in the database |
|---|---|---|
| `POST auth/token/`, `GET me/` | everyone | Log in, then look up the user's role in `PolicyHolder` / `Adjuster` |
| `GET claims/` | member, adjuster | `SELECT` the member's own claims (with payout), or the adjuster's assigned claims |
| `GET next-ids/` | member, adjuster | Next free `ClaimID` / `PaymentID` (`MAX + 1`) |
| `POST claims/file/` | member | Pick the least-loaded adjuster, then `CALL sp_FileClaim` |
| `POST claims/{id}/approve/` | adjuster | `CALL sp_ApproveClaim` |
| `POST claims/{id}/reject/` | adjuster | `CALL sp_RejectClaim` |
| `GET policies/`, `providers/`, `benefits/` | member, adjuster | Reference lists for forms and names |
| `GET bank-accounts/`, `claim-documents/`, `payouts/` | adjuster | Rows tied to the adjuster's assigned claims |
| `GET endusers/`, `policyholders/`, `adjusters/` | adjuster | Read-only people lists |

Request bodies, responses and error codes are in [`docs/API.md`](docs/API.md).

## 4. How to run it

**You need:**

- Python 3.12
- MySQL 8.0.16 or later
- Node.js 20.19+ or 22.12+

```bash
git clone https://github.com/SiddharthEng24/ClaimsFlow.git
cd ClaimsFlow
```

**1. API setup** (from the repo root):

```bash
py -3.12 -m venv venv               # macOS/Linux: python3.12 -m venv venv
venv\Scripts\activate               # macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
```

Create a file named `.env` in the repo root. It is git-ignored. It holds one
line:

```ini
DJANGO_DB_PASSWORD=your-mysql-root-password
```

**2. Build the database.** Run these four steps in this order:

```bash
mysql -u root -p < schema.sql          # tables, constraints, views, procedures, triggers
python manage.py migrate               # Django's own login tables (insurance tables untouched)
mysql -u root -p < seed.sql            # sample data
python manage.py create_test_users     # the two demo logins
```

- **PowerShell:** `<` doesn't work there, so wrap each mysql line, e.g.
  `cmd /c "mysql -u root -p < schema.sql"`.
- **`mysql` not on your PATH:** use its full path, e.g.
  `"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe"`.

**3. Start the API:**

```bash
python manage.py runserver
```

It runs at http://localhost:8000. Leave this terminal open.

**4. Start the web app** in a second terminal:

```bash
cd frontend
npm install
cp .env.example .env                   # Windows: copy .env.example .env
npm run dev
```

**5. Open http://localhost:5173** and log in. Use `localhost`, not
`127.0.0.1`.

**Logins** (development only):

| Username | Password | Role |
|---|---|---|
| `siddharth` | `claimsflow-member-dev` | Member: policyholder 1001, claim 8001 |
| `amrita` | `claimsflow-adjuster-dev` | Adjuster 5001: claims 8001 and 8003 assigned |

**To reset the sample data** (for example, after approving claim 8003): run
`mysql -u root -p < seed.sql`. Logins are kept.

## 5. User guide

The app works on phones and desktops. On a narrow screen the menu moves to
the top.

**Member:**

1. Log in. **My claims** shows three totals (reimbursed this year, claims
   filed, awaiting review) and a table of your claims. The filter pills show
   All, Pending or Approved claims.
2. **File a claim:** choose the policy and provider, the date of service and
   the amount. Your name is already filled in as the claimant; change it for
   a dependant. Add a receipt number if you have one, then press **Submit
   claim**.
3. If something isn't allowed, the form says why next to the field. For
   example, the provider may not be covered by your policy.

**Adjuster:**

1. Log in. The **Review queue** lists the claims assigned to you. The filter
   pills show Pending, Approved or All assigned claims.
2. Click a claim to see the claimant, provider, policy, amount, service date
   and receipt.
3. To **approve**:
   - Coverage and the amount are already filled in from the policy's benefit,
     and you can change them. The amount can't exceed what was submitted.
   - Pick the bank account to pay, then press **Approve**.
4. To **reject**: press **Reject**, then confirm.
5. After a decision, the next claim opens. Approved claims show their payout.

A five-minute walk-through for the demo is in [`docs/DEMO.md`](docs/DEMO.md).

## 6. Troubleshooting

| Problem | Fix |
|---|---|
| `Access denied for user 'root'` | The password in `.env` doesn't match your MySQL root password. |
| `Unknown database 'Group12_InsuranceDB'` | Run `schema.sql` (step 2). |
| Login fails | Run `python manage.py create_test_users`. Rebuilding with `schema.sql` deletes logins. |
| The web app shows a network error | Start the API (step 3), and open `localhost`, not `127.0.0.1`. |
| "Claim #8003 is no longer pending" | It was already decided. Reset the data with `seed.sql`. |
| `Table ... doesn't exist` on Linux | Linux MySQL is case-sensitive; set `lower_case_table_names=1`. |

## 7. Known limitations

- **Documents aren't uploaded.** A claim stores a receipt **reference number**,
  not a file.
- **No screen or endpoint uses the four views yet.** They can be queried
  directly, e.g. `SELECT * FROM vw_AdjusterWorkload;`.
- **The `Closed` claim status** is allowed by the schema, but nothing in the
  app sets it.
- **IDs are `MAX + 1`, not `AUTO_INCREMENT`,** because the GPR3 IDs were kept.
  If two people submit at the same moment, the second gets a fresh ID and the
  app retries once.
