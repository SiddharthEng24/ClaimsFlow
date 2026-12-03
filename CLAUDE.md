# Claimsflow - Project Guide for Claude Code

## What this is
Claimsflow is a CPSC 471 (Database Management Systems) group project at the
University of Calgary: a mobile-friendly web app for insurance reimbursement
claims. Policyholders file claims and upload documents; adjusters are assigned
claims, verify them, set payouts, and close them. Group 12: Siddharth Engineer
(lead), Brian Chhan, Tiffany Okura. The React frontend is built separately by
teammates and consumes this API.

## Stack
- Backend: Django + Django REST Framework
- Database: MySQL 8.0.46, local, database name `Group12_InsuranceDB`
- Frontend: React (separate, not in this repo's scope)

## Architecture rules (this is a SQL course - follow exactly)
1. `schema.sql` in the project root is the SINGLE SOURCE OF TRUTH for the
   database. It builds all tables, CHECK constraints, indexes, 4 views, 3 stored
   procedures, and 4 triggers.
2. Do NOT create or migrate tables with Django. Django uses UNMANAGED models
   (`managed = False`) generated from the existing database with `inspectdb`.
   Django must never own or alter the schema.
   Carve-out (approved): migrate IS run, but only creates Django's own
   auth-support tables (auth_*, django_*, authtoken_token, and the managed
   claims_userprofile link model). The insurance tables are unmanaged, so
   their migration operations are no-ops; verify with manage.py sqlmigrate
   before applying any new migration. Because schema.sql drops the whole
   database, a full rebuild is schema.sql -> manage.py migrate -> seed.sql ->
   manage.py create_test_users. Re-running only seed.sql keeps users and tokens.
3. The claim write workflow (file / approve / reject) goes through the stored
   procedures `sp_FileClaim`, `sp_ApproveClaim`, `sp_RejectClaim`, called via a
   database cursor, NOT the ORM.
4. Reporting endpoints query the SQL views (`vw_ClaimSummary`,
   `vw_MemberReimbursementTotals`, `vw_ClaimsByStatus`, `vw_AdjusterWorkload`)
   with raw SQL, not ORM aggregates.
5. Surface MySQL trigger messages (SIGNAL / SQLSTATE 45000) back through the API
   so business-rule violations are visible, not swallowed.

## Database connection
- Host: `localhost`  Port: `3306`  User: `root`
- Database: `Group12_InsuranceDB`
- Password: read from the `DJANGO_DB_PASSWORD` environment variable. Never
  hardcode it in `settings.py`.
- MySQL driver: prefer `mysqlclient`; if it fails to build on Windows, use
  `pymysql` with `pymysql.install_as_MySQLdb()`.

## Schema notes to respect
- EndUser is an ISA root specialized into PolicyHolder and Adjuster (three
  separate tables, not one user with a role flag).
- Composite primary keys exist on Beneficiary, PremiumPayment, ProvidesService.
  These need Django 5.2+ `CompositePrimaryKey`; on older Django use a surrogate
  key plus a unique constraint on the same columns. Confirm the Django version
  before relying on either.
- `Claim.PaymentID` is nullable: a claim is Pending before a payout exists.
- The column is spelled `ClaimantName` (the submitted DDL had `ClaimnantName`;
  it was corrected - keep teammate code and the GPR3 doc in sync).

## Standing working rules
- After each working stage: confirm it runs, append a dated entry to
  `CHANGELOG.md` describing what changed and why, then make a git commit with a
  clear conventional message (e.g. `feat: add stored-procedure claim endpoints`).
- NEVER backdate commits. Commit dates reflect when the work actually happened.
- Never commit secrets, the virtualenv, `__pycache__`, or `.env`.
- When you change anything in `schema.sql`, log it in `CHANGELOG.md` and tell
  the user, because the unmanaged models must be re-synced by hand afterward.
