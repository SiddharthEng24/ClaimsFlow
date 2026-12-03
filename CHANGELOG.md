# Claimsflow - Change Log

Every change to the database schema and the project is recorded here, newest first.
Format: date, what changed, why, and how to revert if you disagree.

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
