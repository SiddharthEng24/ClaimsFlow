# Claimsflow

CPSC 471 (Database Management Systems), University of Calgary.
Group 12: Siddharth Engineer, Brian Chhan, Tiffany Okura.

Claimsflow is a mobile-friendly web app for insurance reimbursement claims.
**Members** (policyholders) file claims and track them. **Adjusters** review
the claims assigned to them, then approve them (which creates a payout) or
reject them.

The app has three parts:

| Part     | Technology                                                            | Where                    |
| -------- | --------------------------------------------------------------------- | ------------------------ |
| Database | MySQL 8.0. Tables, constraints, views, stored procedures and triggers | `schema.sql`, `seed.sql` |
| API      | Django + Django REST Framework                                        | `config/`, `claims/`     |
| Web app  | React + TypeScript (Vite)                                             | `frontend/`              |

**The database is the source of truth.** Django never creates or changes the
insurance tables. Every claim write (file, approve, reject) is a stored
procedure call. The full SQL, with what changed since GPR3, is in
[`docs/SQL_STATEMENTS.md`](docs/SQL_STATEMENTS.md).

**Contents**

- [Quick start](#quick-start)
  - [1. Install the tools](#1-install-the-tools)
  - [2. Get the code](#2-get-the-code)
  - [3. Set up the API](#3-set-up-the-api)
  - [4. Build the database](#4-build-the-database)
  - [5. Start the API](#5-start-the-api)
  - [6. Start the web app](#6-start-the-web-app)
- [Logins](#logins)
- [User guide](#user-guide)
- [Demo script](#demo-script)
- [Day-to-day commands](#day-to-day-commands)
- [Troubleshooting](#troubleshooting)
- [Project layout](#project-layout)
- [How the backend works](#how-the-backend-works)
- [API reference](#api-reference)

---

## Quick start

This takes about 15 minutes the first time. After that you only need
[steps 5 and 6](#5-start-the-api).

### 1. Install the tools

| Tool         | Version                            | Check with                                               |
| ------------ | ---------------------------------- | -------------------------------------------------------- |
| Python       | **3.12**                           | `py -3.12 --version` (Windows) or `python3.12 --version` |
| MySQL Server | **8.0.16 or later** (8.0.x tested) | `mysql --version`                                        |
| Node.js      | **20.19+ or 22.12+**               | `node --version`                                         |
| Git          | any                                | `git --version`                                          |

- **MySQL on Windows:** the MySQL Installer's "Server only" option is enough.
  Remember the **root password** you set, because you'll need it in step 3.
- **MySQL on macOS:** `brew install mysql`. Also run
  `brew install mysql-client pkg-config`, which the Python MySQL driver needs.
- **`mysql` not found?** It may not be on your PATH. On Windows the client is
  usually at `C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe`. Use that
  full path, in quotes, wherever this guide says `mysql`.

### 2. Get the code

```bash
git clone https://github.com/SiddharthEng24/ClaimsFlow.git
cd ClaimsFlow
```

All commands below run from this folder (the repo root) unless a step says
`cd frontend`.

### 3. Set up the API

Create a Python virtual environment and install the dependencies:

```bash
# Windows (PowerShell or cmd)
py -3.12 -m venv venv
venv\Scripts\activate
pip install -r requirements.txt

# macOS / Linux
python3.12 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

Your prompt now starts with `(venv)`. Activate the venv again in every new
terminal you use for the API.

Next, create a file named **`.env`** in the repo root. It's git-ignored, so
your password never gets committed. Put one line in it:

```ini
DJANGO_DB_PASSWORD=your-mysql-root-password
```

### 4. Build the database

Run these four steps **in this order**:

```bash
mysql -u root -p < schema.sql           # 1. create the database: tables, views, procedures, triggers
python manage.py migrate                # 2. create Django's own login tables
mysql -u root -p < seed.sql             # 3. load the sample data
python manage.py create_test_users      # 4. create the two demo logins
```

| Step                   | What it does                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| 1. `schema.sql`        | Drops and recreates `Group12_InsuranceDB`. **This deletes everything, logins included.**     |
| 2. `migrate`           | Adds Django's tables for logins, sessions and tokens. It never touches the insurance tables. |
| 3. `seed.sql`          | Empties the insurance tables and loads the sample data.                                      |
| 4. `create_test_users` | Creates the `siddharth` and `amrita` logins and links them to the sample people.             |

**PowerShell doesn't support `<`.** Run the two mysql steps through `cmd`
instead:

```powershell
cmd /c "mysql -u root -p < schema.sql"
cmd /c "mysql -u root -p < seed.sql"
```

If `mysql` isn't on your PATH, use the full path:

```powershell
cmd /c """C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe"" -u root -p < schema.sql"
```

**Check it worked:** `python manage.py check` should print
`System check identified no issues`.

### 5. Start the API

```bash
python manage.py runserver
```

The API is now at http://localhost:8000/api/. Leave this terminal open.

### 6. Start the web app

Open a **second terminal**:

```bash
cd frontend
npm install                 # first time only (and after package.json changes)
```

Next, create **`frontend/.env`**. It holds just the API address:

```bash
cp .env.example .env        # macOS / Linux / Git Bash
copy .env.example .env      # Windows cmd / PowerShell
```

Then start the app:

```bash
npm run dev
```

Open **http://localhost:5173** and log in with one of the [logins](#logins)
below.

> Use `localhost`, not `127.0.0.1`. The API only accepts requests from
> `http://localhost:5173` (and `:3000`), and browsers treat the two names as
> different sites. If Vite says port 5173 is taken and picks another port, stop
> whatever is using 5173 instead, because the API won't accept the other port.

---

## Logins

Created by `python manage.py create_test_users`. These are for development
only: the passwords are public in this repo.

| Username    | Password                  | Role         | Person             | Their data                                                                           |
| ----------- | ------------------------- | ------------ | ------------------ | ------------------------------------------------------------------------------------ |
| `siddharth` | `claimsflow-member-dev`   | **Member**   | Siddharth Engineer | PolicyHolder 1001, policy 3001 (Standard Health Plan), bank account 2001, claim 8001 |
| `amrita`    | `claimsflow-adjuster-dev` | **Adjuster** | Amrita Singh       | Adjuster 5001. Assigned claims 8001 (Approved) and 8003 (Pending)                    |

Roles aren't stored on the login. They come from the database: a login linked
to a `PolicyHolder` is a member, and one linked to an `Adjuster` is an
adjuster. The app opens the right screens for each role automatically.

To pick your own passwords, set `CLAIMSFLOW_MEMBER_PASSWORD` and
`CLAIMSFLOW_ADJUSTER_PASSWORD` in `.env` before running `create_test_users`.

---

## User guide

The app works on a phone or a desktop. On a narrow screen the sidebar moves
to the top and the panels stack.

### Members

**My claims** (`/member/claims`) is the home screen.

- **Three summary tiles:** Reimbursed this year, Claims filed, and Awaiting
  review.
- **A table of your claims:** claim number and policy, service date,
  provider, amount, and status (Pending, Approved or Rejected).
- **Filter pills** (All, Pending, Approved) narrow the table.

**File a claim** is the button at the top right.

1. **Policy:** chosen for you if you have only one.
2. **Service provider:** pick from the list. It must be one your policy
   covers. If it isn't, the form says so under the field.
3. **Date of service:** can't be in the future.
4. **Amount claimed:** the total on your receipt.
5. **Claimant name:** filled in with your name. Change it if the service was
   for a dependant.
6. **Receipt reference** (optional): the receipt or invoice number.

Press **Submit claim**. You return to My claims with a "Claim #N submitted"
banner, and the new claim is listed as Pending.

You never choose an adjuster. The system assigns the claim to whichever
adjuster has the fewest pending claims.

### Adjusters

**Review queue** (`/adjuster/queue`) is the home screen.

- **Header:** your pending count, plus filter pills: **Pending** (the
  default), **Approved** and **All assigned**.
- **Left:** your assigned claims, showing number, claimant, amount and date.
  Click one to open it.
- **Right:** the selected claim. You see the claimant, provider, policy,
  submitted amount, service date and receipt reference, then the decision
  form:
  - **Coverage (%):** pre-filled from the policy's benefit. The policy's
    benefits are listed under the field.
  - **Reimburse ($):** calculated from the coverage. You can change it, but it
    can't be more than the amount submitted.
  - **Pay to:** the claimant's bank account.
- **Approve $X** creates the payout and marks the claim Approved.
- **Reject** asks you to confirm first, then marks the claim Rejected.

After either action, a confirmation appears and the next claim opens. If the
claim was already handled elsewhere, an inline message explains it and the
queue refreshes.

Approved claims show their payout (amount, coverage, account, date) instead
of the form. You only ever see the claims assigned to you.

---

## Demo script

A five-minute walk-through that shows every feature, starting from fresh sample
data:

1. **Reset the data:** run `mysql -u root -p < seed.sql`.
2. **Log in as `siddharth`.** My claims shows claim 8001: Approved, $240.00
   reimbursed. The "Reimbursed this year" tile reads $240.00.
3. **Show a rule the database enforces:**
   - Click **File a claim**. Choose policy _Standard Health Plan_ and provider
     _ClearView Optometry_, with any past date and amount.
   - Submit. The form shows that the provider isn't covered by the policy.
     That check comes from the `sp_FileClaim` stored procedure.
4. **File a real claim:** change the provider to _Calgary General Hospital_
   and submit. Claim #8004 appears as Pending.
5. **Log out, then log in as `amrita`.**
   - The queue shows claim 8003 (Tiffany Okura, $90.00), with coverage 90%,
     reimbursement $81.00 and account 2003 already filled in.
   - Claim 8004 isn't in amrita's queue. It went to adjuster 5002, who had
     fewer pending claims.
6. **Approve 8003.** The confirmation appears, and the queue shows "No pending
   claims". Switch to **Approved** to see the new payout.
7. **Show rejecting:** reset the data (step 1) and click **Reject** on 8003.
   Then confirm.
8. **Show phone layout:** narrow the browser window, or use your browser's
   device toolbar (F12, then the phone icon).

Reset the data again afterwards (step 1).

---

## Day-to-day commands

| Task                                          | Command                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Start the API                                 | `venv\Scripts\activate` (or `source venv/bin/activate`), then `python manage.py runserver` |
| Start the web app                             | `cd frontend`, then `npm run dev`                                                          |
| Reset the sample data (keeps logins)          | `mysql -u root -p < seed.sql`                                                              |
| Rebuild everything after `schema.sql` changes | The four steps in [Build the database](#4-build-the-database)                              |
| Check the frontend compiles                   | `cd frontend`, then `npm run build`                                                        |
| Lint the frontend                             | `cd frontend`, then `npm run lint`                                                         |
| Browse the API in a browser                   | http://localhost:8000/api/. Log in at `/api-auth/login/`                                   |

**After `git pull`:** check `CHANGELOG.md`.

- If an entry mentions `schema.sql`, rebuild the database.
- If `requirements.txt` or `frontend/package.json` changed, re-run
  `pip install -r requirements.txt` or `npm install`.

---

## Troubleshooting

| Problem                                                | Fix                                                                                                                                                                           |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Access denied for user 'root'@'localhost'`            | The password in `.env` (`DJANGO_DB_PASSWORD`) doesn't match your MySQL root password.                                                                                         |
| `Unknown database 'Group12_InsuranceDB'`               | Run step 1 of [Build the database](#4-build-the-database).                                                                                                                    |
| `pip install` fails building `mysqlclient`             | Use Python **3.12**, which has a ready-made Windows build. On macOS, install `mysql-client` and `pkg-config` first (see step 1).                                              |
| `Table '...' doesn't exist` on **Linux**               | Linux MySQL is case-sensitive about table names and the models use lowercase names. Set `lower_case_table_names=1` before the server is first initialised, or tell Siddharth. |
| Login fails with "Unable to log in"                    | Run `python manage.py create_test_users`. Rebuilding from `schema.sql` deletes all logins.                                                                                    |
| Login works but shows "No access"                      | The login isn't linked to a member or adjuster. Run `python manage.py create_test_users` again.                                                                               |
| The web app shows "Failed to fetch" or a network error | The API isn't running (step 5). Or you opened `127.0.0.1` instead of `localhost`. Or `frontend/.env` is missing.                                                              |
| Vite started on a port other than 5173                 | Something else is using 5173. Stop it and restart `npm run dev`.                                                                                                              |
| "Claim #8003 is no longer pending"                     | It was already approved or rejected. Reset with `seed.sql`.                                                                                                                   |
| `npm run dev` errors about the Node version            | Install Node 20.19+ or 22.12+.                                                                                                                                                |

---

## Project layout

```
schema.sql              database: tables, constraints, indexes, views, procedures, triggers
seed.sql                sample data (re-runnable; resets the insurance tables)
docs/SQL_STATEMENTS.md  every SQL statement, plus the revisions since GPR3
CHANGELOG.md            dated record of every change and why
config/                 Django settings and URLs
claims/
  models.py             unmanaged models mirroring schema.sql (Django never alters tables)
  procedures.py         stored-procedure calls and MySQL-error -> HTTP mapping
  views.py              API endpoints and per-role scoping
  serializers.py        JSON shapes
  permissions.py        member / adjuster roles, read from the database
  management/commands/create_test_users.py
frontend/
  src/api/              typed fetch client, endpoints, TanStack Query hooks
  src/auth/             login state (token + current user)
  src/components/       app shell, buttons, form fields, status pills, tables
  src/pages/member/     My claims, File a claim
  src/pages/adjuster/   Review queue
  src/styles/tokens.css design tokens (colours, type, spacing)
```

---

## How the backend works

The backend is a thin layer between the web app and the database. Its job is
to check who is asking, send the right SQL to MySQL, and return the result as
JSON. The business rules live in the database itself.

```
React web app  --HTTP + JSON-->  Django REST API  --SQL-->  MySQL (Group12_InsuranceDB)
 (frontend/)                      (claims/)                   tables, views, procedures, triggers
```

### What each part is for

| Part | What it's for |
|---|---|
| `config/settings.py` | Connects Django to MySQL (`Group12_InsuranceDB` on `localhost:3306`), reads the password from `.env`, and allows the web app's address (CORS). |
| `config/urls.py`, `claims/urls.py` | Map each URL under `/api/` to the code that handles it. |
| `claims/models.py` | Describes the existing tables so Django can read them. Every model is `managed = False`: Django never creates, changes or deletes tables. `schema.sql` owns them. |
| `claims/views.py` | The endpoints. Each one decides which rows the caller may see (a member sees only their own claims; an adjuster sees only the claims assigned to them) and runs the query. |
| `claims/procedures.py` | All database writes. Filing, approving and rejecting each run one `CALL` to a stored procedure (`sp_FileClaim`, `sp_ApproveClaim`, `sp_RejectClaim`). It also turns MySQL errors (for example a procedure's `SIGNAL`) into clear error messages. |
| `claims/serializers.py` | Converts rows to JSON and checks the shape of incoming requests (required fields, number and date formats). |
| `claims/permissions.py` | Works out each user's role from the database. A login linked to a `PolicyHolder` row is a member; one linked to an `Adjuster` row is an adjuster. |
| `claims/management/commands/create_test_users.py` | Creates the two demo logins and links them to the sample people. |

### How the main actions reach the database

| Action in the app | Endpoint | What happens in MySQL |
|---|---|---|
| Log in | `POST /api/auth/token/`, `GET /api/me/` | Checks the password, then looks up the user's `EndUser`, and whether they're in `PolicyHolder` or `Adjuster`. |
| View my claims (member) | `GET /api/claims/` | `SELECT` from `Claim` `LEFT JOIN Payout`, only the member's own claims. |
| File a claim (member) | `GET /api/next-ids/`, then `POST /api/claims/file/` | Gets the next free ID, picks the adjuster with the fewest pending claims, then `CALL sp_FileClaim(...)`. |
| Review queue (adjuster) | `GET /api/claims/`, `/api/claim-documents/`, `/api/bank-accounts/`, `/api/payouts/` | `SELECT`s limited to claims where `Claim.EmployeeID` is that adjuster. |
| Approve (adjuster) | `POST /api/claims/{id}/approve/` | Checks the claim is assigned to them, then `CALL sp_ApproveClaim(...)`, which creates the `Payout` and marks the claim Approved in one transaction. |
| Reject (adjuster) | `POST /api/claims/{id}/reject/` | Checks the claim is assigned to them, then `CALL sp_RejectClaim(...)`. |

The exact SQL for every row of this table is in
[`docs/SQL_STATEMENTS.md`](docs/SQL_STATEMENTS.md), section 7. The full list of
endpoints, request bodies and error codes is in the API reference below.

### What the web app is for

`frontend/` is a React app that calls the API above. It has no database
access of its own.

| Folder | What it's for |
|---|---|
| `src/api/` | Sends requests to the API with the login token, and caches the answers. |
| `src/auth/` | Remembers who is logged in. |
| `src/pages/` | The screens: Login, My claims, File a claim, and Review queue. |
| `src/components/` | Shared pieces such as the sidebar, buttons, form fields and status pills. |

---

# API reference

The rest of this file is for anyone calling the API directly (the web app
already does all of this). All paths start with `http://localhost:8000`.

- [Authentication (token flow)](#authentication-token-flow)
- [Who am I: `/api/me/`](#who-am-i-apime)
- [Endpoints](#endpoints)
- [JSON conventions](#json-conventions)
- [Resources (response fields)](#resources-response-fields)
- [Claim workflow: file, approve, reject](#claim-workflow-file-approve-reject)
- [Next-ID helper](#next-id-helper)
- [Errors](#errors)
- [Known gaps](#known-gaps)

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

---

## Known gaps

These aren't built yet:

- **No document upload.** Filing stores a `receipt` reference string only, so
  the review screen shows the reference, not a file.
- **No reporting endpoints.** `schema.sql` defines four views
  (`vw_ClaimSummary`, `vw_MemberReimbursementTotals`, `vw_ClaimsByStatus`,
  `vw_AdjusterWorkload`), but no endpoint or screen uses them yet. You can
  query them directly in MySQL, e.g. `SELECT * FROM vw_AdjusterWorkload;`.
- **No pagination** on lists.
- **Claim status `Closed`** is allowed by the schema, but nothing in the app
  sets it.

See `CHANGELOG.md` for the full history and the reasons behind each change.
