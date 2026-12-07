# Claimsflow: SQL statements (revised)

CPSC 471, Group 12: Siddharth Engineer, Brian Chhan, Tiffany Okura.

This document lists every SQL statement behind Claimsflow, in its current
(revised) form:

- the database definition
- the views, stored procedures and triggers
- the sample data
- the exact statements the web app runs for each user action

**DBMS:** MySQL 8.0, version 8.0.16 or later. The schema needs `CHECK`
constraints and `SIGNAL`, which older versions parse but ignore.

**Source files:** the runnable versions live in the repository:

- `schema.sql` builds the database.
- `seed.sql` loads the sample data.
- `claims/procedures.py` and `claims/views.py` hold the statements the API
  runs.

Sections 2 to 6 are copied from `schema.sql` and `seed.sql` unchanged. If
those files change, update this document to match.

**Parameters:** in section 7, `?` marks a value the API binds at run time.
Values are always bound by the MySQL driver and never pasted into the SQL
text.

---

## Contents

1. [What changed since the GPR3 submission](#1-what-changed-since-the-gpr3-submission)
2. [Tables (DDL)](#2-tables-ddl)
3. [Indexes](#3-indexes)
4. [Views](#4-views)
5. [Stored procedures](#5-stored-procedures)
6. [Triggers](#6-triggers)
7. [Transactions the application runs](#7-transactions-the-application-runs)
8. [Errors raised by the database](#8-errors-raised-by-the-database)
9. [Sample data (`seed.sql`)](#9-sample-data-seedsql)

---

## 1. What changed since the GPR3 submission

The DDL and sample data submitted in GPR3 are the baseline. Every change
below is also recorded, with its reason, in `CHANGELOG.md`.

### Schema changes

| Change | Why |
|---|---|
| `Claim.PaymentID` is now `NULL`able (it was `NOT NULL`). | A claim is filed and waits as `Pending` before any payout exists. A required payout forced a fake payout onto every pending claim. |
| Column `ClaimnantName` renamed to `ClaimantName`. | Spelling fix. |
| `UNIQUE (Email)` on `EndUser`. | Two users can't share an email. |
| `UNIQUE (EndUserID)` on `PolicyHolder` and `Adjuster`. | Each end user specializes at most once per subclass, making the ISA links truly 1:1. |
| `CHECK` constraints added. | Amounts can't be negative (`PremiumPayment`, `Benefits`, `Payout`, `Claim`). `PercentageReimbursed` must be 0–100. `ClaimStatus` must be one of `Pending`, `Approved`, `Rejected`, `Closed`. |
| `ENGINE=InnoDB` and `utf8mb4` stated on every table. | InnoDB is the engine that enforces foreign keys. |
| Indexes added: `idx_claim_status`, `idx_claim_submitdate`, `idx_payout_paymentdate`. | They support filtering by status and sorting by date. |
| 4 views added. | Reporting queries over several tables. |
| 3 stored procedures added: `sp_FileClaim`, `sp_ApproveClaim`, `sp_RejectClaim`. | The whole claim workflow (file, approve, reject) runs as one transaction per call inside the database. |
| 4 triggers added. | They enforce the disjoint ISA rule, and that an Approved claim must have a payout. |

### Later revisions to the procedures

- **`sp_ApproveClaim` and `sp_RejectClaim`:**
  - They first lock the claim row with `SELECT ... FOR UPDATE`. They then
    refuse a claim that doesn't exist (errno 45001) or isn't `Pending`
    (45002), and they do this before writing anything.
  - The lock means two adjusters approving the same claim at the same moment
    can't both succeed.
- **`sp_FileClaim`** now checks three things before inserting anything:
  - the policy exists (45005)
  - the policy belongs to the member filing (45003)
  - the provider serves that policy (45004)

  Before this change, a member could file against someone else's policy.
- **All three procedures** declare
  `EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END`. On any error
  they undo their own work and pass the original error back to the caller.

### Sample data change

- **Claim 8003** is now a real `Pending` claim with `PaymentID NULL`.
  - **What changed:** payout 7003 is no longer created.
  - **Why:** GPR3 linked this pending claim to a payout. That credited an
    unapproved claim as reimbursed, and left no pending claim to approve in
    the demo.

### Where the application logic lives

- The database owns the schema and the business rules.
- The Django API is a thin layer over it:
  - Reads are plain `SELECT`s.
  - Every claim write goes through one of the three stored procedures, called
    with `CALL`.
  - Errors raised in the database with `SIGNAL` are passed back to the user as
    readable messages (see [section 8](#8-errors-raised-by-the-database)).

---

## 2. Tables (DDL)

The database is dropped and recreated each time `schema.sql` runs.

```sql
DROP DATABASE IF EXISTS Group12_InsuranceDB;
CREATE DATABASE Group12_InsuranceDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE Group12_InsuranceDB;

-- EndUser: base entity for both PolicyHolders and Adjusters (ISA root).
CREATE TABLE EndUser (
    EndUserID   INT          NOT NULL,
    Email       VARCHAR(100) NOT NULL,
    FullName    VARCHAR(100) NOT NULL,
    PhoneNumber VARCHAR(20),
    DateofBirth DATE,
    PRIMARY KEY (EndUserID),
    CONSTRAINT uq_enduser_email UNIQUE (Email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- PolicyHolder: an EndUser who holds policies.
CREATE TABLE PolicyHolder (
    CertificateID INT         NOT NULL,
    Gender        VARCHAR(20),
    EndUserID     INT         NOT NULL,
    PRIMARY KEY (CertificateID),
    CONSTRAINT uq_policyholder_enduser UNIQUE (EndUserID),
    FOREIGN KEY (EndUserID) REFERENCES EndUser (EndUserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Adjuster: an EndUser who processes claims.
CREATE TABLE Adjuster (
    EmployeeID INT NOT NULL,
    EndUserID  INT NOT NULL,
    PRIMARY KEY (EmployeeID),
    CONSTRAINT uq_adjuster_enduser UNIQUE (EndUserID),
    FOREIGN KEY (EndUserID) REFERENCES EndUser (EndUserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Beneficiary: weak entity, composite PK (CertificateID, FullName).
CREATE TABLE Beneficiary (
    CertificateID          INT          NOT NULL,
    FullName               VARCHAR(100) NOT NULL,
    RelationToPolicyholder VARCHAR(50),
    DateOfBirth            DATE,
    Gender                 VARCHAR(20),
    PRIMARY KEY (CertificateID, FullName),
    FOREIGN KEY (CertificateID) REFERENCES PolicyHolder (CertificateID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- BankAccount: owned by exactly one PolicyHolder.
CREATE TABLE BankAccount (
    AccountID         INT NOT NULL,
    InstitutionNumber VARCHAR(10),
    TransferNumber    VARCHAR(10),
    CertificateID     INT NOT NULL,
    PRIMARY KEY (AccountID),
    FOREIGN KEY (CertificateID) REFERENCES PolicyHolder (CertificateID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- PremiumPayment: composite PK (AccountID, PaymentDate).
CREATE TABLE PremiumPayment (
    AccountID     INT           NOT NULL,
    PaymentDate   DATE          NOT NULL,
    PaymentAmount DECIMAL(12,2) NOT NULL,
    PRIMARY KEY (AccountID, PaymentDate),
    FOREIGN KEY (AccountID) REFERENCES BankAccount (AccountID),
    CONSTRAINT chk_premium_amount CHECK (PaymentAmount >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- InsurancePolicy: every policy belongs to a specific PolicyHolder.
CREATE TABLE InsurancePolicy (
    PolicyID        INT NOT NULL,
    Description     VARCHAR(255),
    EffectivePeriod VARCHAR(100),
    FamilyCoverage  BOOLEAN,
    CertificateID   INT NOT NULL,
    PRIMARY KEY (PolicyID),
    FOREIGN KEY (CertificateID) REFERENCES PolicyHolder (CertificateID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Benefits: an InsurancePolicy must include at least one benefit.
CREATE TABLE Benefits (
    BenefitsID      INT NOT NULL,
    BenefitCoverage DECIMAL(12,2),
    BenefitType     VARCHAR(50),
    PolicyID        INT NOT NULL,
    PRIMARY KEY (BenefitsID),
    FOREIGN KEY (PolicyID) REFERENCES InsurancePolicy (PolicyID),
    CONSTRAINT chk_benefit_coverage CHECK (BenefitCoverage >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ServiceProvider.
CREATE TABLE ServiceProvider (
    ProviderID      INT          NOT NULL,
    Name            VARCHAR(100) NOT NULL,
    ComplyAgreement BOOLEAN,
    PRIMARY KEY (ProviderID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ProvidesService: M:N between InsurancePolicy and ServiceProvider.
CREATE TABLE ProvidesService (
    PolicyID   INT NOT NULL,
    ProviderID INT NOT NULL,
    PRIMARY KEY (PolicyID, ProviderID),
    FOREIGN KEY (PolicyID)   REFERENCES InsurancePolicy (PolicyID),
    FOREIGN KEY (ProviderID) REFERENCES ServiceProvider (ProviderID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Payout: one payout paid into one BankAccount.
CREATE TABLE Payout (
    PaymentID            INT           NOT NULL,
    ReimbursedAmount     DECIMAL(12,2) NOT NULL,
    PercentageReimbursed DECIMAL(5,2),
    PaymentDate          DATE,
    AccountID            INT           NOT NULL,
    PRIMARY KEY (PaymentID),
    FOREIGN KEY (AccountID) REFERENCES BankAccount (AccountID),
    CONSTRAINT chk_payout_amount     CHECK (ReimbursedAmount >= 0),
    CONSTRAINT chk_payout_percentage CHECK (PercentageReimbursed BETWEEN 0 AND 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Claim: filed by 1 PolicyHolder, processed by 1 Adjuster, covered by 1
-- Policy, linked to 1 ServiceProvider, resulting in at most 1 Payout.
CREATE TABLE Claim (
    ClaimID        INT NOT NULL,
    SubmissionDate DATE,
    ServiceDate    DATE,
    ClaimStatus    VARCHAR(30),
    SubmittedTotal DECIMAL(12,2),
    ClaimantName   VARCHAR(100),
    PaymentID      INT NULL,              -- nullable: a claim is Pending before a payout exists
    ProviderID     INT NOT NULL,
    PolicyID       INT NOT NULL,
    EmployeeID     INT NOT NULL,
    CertificateID  INT NOT NULL,
    PRIMARY KEY (ClaimID),
    FOREIGN KEY (PaymentID)     REFERENCES Payout (PaymentID),
    FOREIGN KEY (ProviderID)    REFERENCES ServiceProvider (ProviderID),
    FOREIGN KEY (PolicyID)      REFERENCES InsurancePolicy (PolicyID),
    FOREIGN KEY (EmployeeID)    REFERENCES Adjuster (EmployeeID),
    FOREIGN KEY (CertificateID) REFERENCES PolicyHolder (CertificateID),
    CONSTRAINT chk_claim_total  CHECK (SubmittedTotal >= 0),
    CONSTRAINT chk_claim_status CHECK (ClaimStatus IN ('Pending','Approved','Rejected','Closed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ClaimDocument: weak entity, 1:1 with Claim.
CREATE TABLE ClaimDocument (
    ClaimID         INT NOT NULL,
    HealthCard      VARCHAR(50),
    TestResults     VARCHAR(255),
    Receipt         VARCHAR(255),
    DiagnosisReport VARCHAR(255),
    Prescription    VARCHAR(255),
    PRIMARY KEY (ClaimID),
    FOREIGN KEY (ClaimID) REFERENCES Claim (ClaimID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

---

## 3. Indexes

InnoDB already indexes every foreign-key column. These three cover the
non-key columns the app filters and sorts on.

```sql
CREATE INDEX idx_claim_status       ON Claim (ClaimStatus);
CREATE INDEX idx_claim_submitdate   ON Claim (SubmissionDate);
CREATE INDEX idx_payout_paymentdate ON Payout (PaymentDate);
```

---

## 4. Views

```sql
-- Full claim picture across six tables.
CREATE OR REPLACE VIEW vw_ClaimSummary AS
SELECT  c.ClaimID,
        c.ClaimStatus,
        c.SubmissionDate,
        c.ServiceDate,
        c.SubmittedTotal,
        c.ClaimantName,
        ph.CertificateID,
        phu.FullName   AS PolicyHolderName,
        adj.EmployeeID,
        adju.FullName  AS AdjusterName,
        sp.Name        AS ProviderName,
        pol.Description AS PolicyDescription,
        p.ReimbursedAmount,
        p.PercentageReimbursed
FROM        Claim           c
JOIN        PolicyHolder    ph  ON c.CertificateID = ph.CertificateID
JOIN        EndUser         phu ON ph.EndUserID    = phu.EndUserID
JOIN        Adjuster        adj ON c.EmployeeID    = adj.EmployeeID
JOIN        EndUser         adju ON adj.EndUserID  = adju.EndUserID
JOIN        ServiceProvider sp  ON c.ProviderID    = sp.ProviderID
JOIN        InsurancePolicy pol ON c.PolicyID      = pol.PolicyID
LEFT JOIN   Payout          p   ON c.PaymentID     = p.PaymentID;

-- Total reimbursed per policyholder.
CREATE OR REPLACE VIEW vw_MemberReimbursementTotals AS
SELECT  ph.CertificateID,
        eu.FullName,
        COUNT(c.ClaimID)                       AS TotalClaims,
        COALESCE(SUM(p.ReimbursedAmount), 0)   AS TotalReimbursed
FROM        PolicyHolder ph
JOIN        EndUser      eu ON ph.EndUserID = eu.EndUserID
LEFT JOIN   Claim        c  ON c.CertificateID = ph.CertificateID
LEFT JOIN   Payout       p  ON c.PaymentID = p.PaymentID
GROUP BY    ph.CertificateID, eu.FullName;

-- Claim counts by status.
CREATE OR REPLACE VIEW vw_ClaimsByStatus AS
SELECT  ClaimStatus,
        COUNT(*)              AS NumClaims,
        SUM(SubmittedTotal)   AS TotalSubmitted
FROM    Claim
GROUP BY ClaimStatus;

-- Adjuster workload.
CREATE OR REPLACE VIEW vw_AdjusterWorkload AS
SELECT  adj.EmployeeID,
        eu.FullName,
        COUNT(c.ClaimID)                                              AS ClaimsAssigned,
        SUM(CASE WHEN c.ClaimStatus = 'Pending' THEN 1 ELSE 0 END)    AS PendingClaims
FROM        Adjuster adj
JOIN        EndUser  eu ON adj.EndUserID = eu.EndUserID
LEFT JOIN   Claim    c  ON c.EmployeeID = adj.EmployeeID
GROUP BY    adj.EmployeeID, eu.FullName;
```

---

## 5. Stored procedures

These carry the claim workflow. The API calls them with `CALL` (see
[section 7](#7-transactions-the-application-runs)).

```sql
DELIMITER $$

-- File a new claim (Pending, no payout yet) plus its first document.
-- Preconditions, checked before anything is inserted:
--   * policy must exist                         -> SIGNAL 45000, MYSQL_ERRNO 45005
--   * policy must belong to the filing holder    -> SIGNAL 45000, MYSQL_ERRNO 45003
--   * provider must serve that policy
--     (row in ProvidesService)                   -> SIGNAL 45000, MYSQL_ERRNO 45004
-- Any error (these SIGNALs, duplicate ClaimID, bad FK, CHECK, or a failure on
-- the ClaimDocument INSERT after the Claim INSERT succeeded) rolls back the
-- whole transaction and is re-raised to the caller unchanged.
CREATE PROCEDURE sp_FileClaim (
    IN p_ClaimID        INT,
    IN p_ServiceDate    DATE,
    IN p_SubmittedTotal DECIMAL(12,2),
    IN p_ClaimantName   VARCHAR(100),
    IN p_ProviderID     INT,
    IN p_PolicyID       INT,
    IN p_EmployeeID     INT,
    IN p_CertificateID  INT,
    IN p_Receipt        VARCHAR(255)
)
BEGIN
    DECLARE v_found INT DEFAULT 0;
    DECLARE v_owner INT;
    DECLARE v_msg   VARCHAR(255);
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION;

    SELECT 1, CertificateID INTO v_found, v_owner
    FROM   InsurancePolicy
    WHERE  PolicyID = p_PolicyID;

    IF v_found = 0 THEN
        SET v_msg = CONCAT('Policy ', p_PolicyID, ' does not exist.');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg, MYSQL_ERRNO = 45005;
    END IF;

    -- Deliberately does not reveal who the real owner is.
    IF NOT (v_owner <=> p_CertificateID) THEN
        SET v_msg = CONCAT('Policy ', p_PolicyID, ' does not belong to policyholder ',
                           p_CertificateID, '.');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg, MYSQL_ERRNO = 45003;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM ProvidesService
                   WHERE PolicyID = p_PolicyID AND ProviderID = p_ProviderID) THEN
        SET v_msg = CONCAT('Provider ', p_ProviderID, ' does not serve policy ',
                           p_PolicyID, '.');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg, MYSQL_ERRNO = 45004;
    END IF;

    INSERT INTO Claim (ClaimID, SubmissionDate, ServiceDate, ClaimStatus,
                       SubmittedTotal, ClaimantName, PaymentID, ProviderID,
                       PolicyID, EmployeeID, CertificateID)
    VALUES (p_ClaimID, CURDATE(), p_ServiceDate, 'Pending',
            p_SubmittedTotal, p_ClaimantName, NULL, p_ProviderID,
            p_PolicyID, p_EmployeeID, p_CertificateID);

    INSERT INTO ClaimDocument (ClaimID, Receipt)
    VALUES (p_ClaimID, p_Receipt);
    COMMIT;
END$$

-- Approve a claim: create the payout and link it, flip status.
-- Preconditions are checked FIRST, under a row lock, so no orphan payout can
-- ever be created and two concurrent approvals cannot both pass the check:
--   * claim must exist     -> SIGNAL 45000, MYSQL_ERRNO 45001
--   * claim must be Pending -> SIGNAL 45000, MYSQL_ERRNO 45002
-- Any error (these SIGNALs, FK/CHECK/duplicate-key) rolls back the whole
-- transaction and is re-raised to the caller unchanged.
CREATE PROCEDURE sp_ApproveClaim (
    IN p_ClaimID          INT,
    IN p_PaymentID        INT,
    IN p_ReimbursedAmount DECIMAL(12,2),
    IN p_Percentage       DECIMAL(5,2),
    IN p_AccountID        INT
)
BEGIN
    DECLARE v_found  INT DEFAULT 0;
    DECLARE v_status VARCHAR(30);
    DECLARE v_msg    VARCHAR(255);
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION;

    -- Lock the claim row until COMMIT/ROLLBACK.
    SELECT 1, ClaimStatus INTO v_found, v_status
    FROM   Claim
    WHERE  ClaimID = p_ClaimID
    FOR UPDATE;

    IF v_found = 0 THEN
        SET v_msg = CONCAT('Claim ', p_ClaimID, ' does not exist.');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg, MYSQL_ERRNO = 45001;
    END IF;

    IF v_status IS NULL OR v_status <> 'Pending' THEN
        SET v_msg = CONCAT('Claim ', p_ClaimID, ' is not Pending (current status: ',
                           COALESCE(v_status, 'NULL'), ') and cannot be approved.');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg, MYSQL_ERRNO = 45002;
    END IF;

    INSERT INTO Payout (PaymentID, ReimbursedAmount, PercentageReimbursed,
                        PaymentDate, AccountID)
    VALUES (p_PaymentID, p_ReimbursedAmount, p_Percentage, CURDATE(), p_AccountID);

    UPDATE Claim
    SET    PaymentID = p_PaymentID,
           ClaimStatus = 'Approved'
    WHERE  ClaimID = p_ClaimID;
    COMMIT;
END$$

-- Reject a claim. Same locked precondition checks as sp_ApproveClaim:
--   * claim must exist      -> SIGNAL 45000, MYSQL_ERRNO 45001
--   * claim must be Pending -> SIGNAL 45000, MYSQL_ERRNO 45002
CREATE PROCEDURE sp_RejectClaim (IN p_ClaimID INT)
BEGIN
    DECLARE v_found  INT DEFAULT 0;
    DECLARE v_status VARCHAR(30);
    DECLARE v_msg    VARCHAR(255);
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION;

    SELECT 1, ClaimStatus INTO v_found, v_status
    FROM   Claim
    WHERE  ClaimID = p_ClaimID
    FOR UPDATE;

    IF v_found = 0 THEN
        SET v_msg = CONCAT('Claim ', p_ClaimID, ' does not exist.');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg, MYSQL_ERRNO = 45001;
    END IF;

    IF v_status IS NULL OR v_status <> 'Pending' THEN
        SET v_msg = CONCAT('Cannot reject a non-Pending claim: claim ', p_ClaimID,
                           ' is ', COALESCE(v_status, 'NULL'), '.');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg, MYSQL_ERRNO = 45002;
    END IF;

    UPDATE Claim SET ClaimStatus = 'Rejected' WHERE ClaimID = p_ClaimID;
    COMMIT;
END$$

DELIMITER ;
```

---

## 6. Triggers

```sql
DELIMITER $$

-- Enforce the disjoint ISA rule: an EndUser cannot be both roles.
CREATE TRIGGER trg_policyholder_not_adjuster
BEFORE INSERT ON PolicyHolder
FOR EACH ROW
BEGIN
    IF EXISTS (SELECT 1 FROM Adjuster WHERE EndUserID = NEW.EndUserID) THEN
        SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'This EndUser is already an Adjuster and cannot also be a PolicyHolder.';
    END IF;
END$$

CREATE TRIGGER trg_adjuster_not_policyholder
BEFORE INSERT ON Adjuster
FOR EACH ROW
BEGIN
    IF EXISTS (SELECT 1 FROM PolicyHolder WHERE EndUserID = NEW.EndUserID) THEN
        SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'This EndUser is already a PolicyHolder and cannot also be an Adjuster.';
    END IF;
END$$

-- A claim cannot be Approved without a linked payout.
CREATE TRIGGER trg_claim_approved_needs_payout_ins
BEFORE INSERT ON Claim
FOR EACH ROW
BEGIN
    IF NEW.ClaimStatus = 'Approved' AND NEW.PaymentID IS NULL THEN
        SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'An Approved claim must have a linked Payout.';
    END IF;
END$$

CREATE TRIGGER trg_claim_approved_needs_payout_upd
BEFORE UPDATE ON Claim
FOR EACH ROW
BEGIN
    IF NEW.ClaimStatus = 'Approved' AND NEW.PaymentID IS NULL THEN
        SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'An Approved claim must have a linked Payout.';
    END IF;
END$$

DELIMITER ;
```

---

## 7. Transactions the application runs

These are the statements the API sends to MySQL for each action in the web
app. They were captured from the running API, and only the formatting has been
tidied. Django also runs its own statements for sessions and login tokens
(`auth_*`, `authtoken_token`); those are left out.

### 7.1 Log in and work out the user's role

The login itself is checked against Django's own `auth_user` table. To decide
whether the user is a member or an adjuster, the API follows the link from
that login to an `EndUser`, then checks which subclass table that `EndUser` is
in.

```sql
-- The EndUser this login belongs to (claims_userprofile is Django's link table)
SELECT EndUserID FROM claims_userprofile WHERE user_id = ? LIMIT 1;

-- A PolicyHolder? Then the role is "member".
SELECT CertificateID, Gender, EndUserID
FROM   PolicyHolder
WHERE  EndUserID = ?
LIMIT  1;

-- Otherwise, an Adjuster? Then the role is "adjuster".
SELECT EmployeeID, EndUserID
FROM   Adjuster
WHERE  EndUserID = ?
LIMIT  1;

-- Name and email shown in the sidebar (GET /api/me/)
SELECT EndUserID, Email, FullName, PhoneNumber, DateofBirth
FROM   EndUser
WHERE  EndUserID = ?
LIMIT  1;
```

### 7.2 Member: "My claims" screen

A member sees only their own claims. The payout is joined in so the screen can
show what was reimbursed.

```sql
SELECT   c.ClaimID, c.SubmissionDate, c.ServiceDate, c.ClaimStatus,
         c.SubmittedTotal, c.ClaimantName, c.PaymentID, c.ProviderID,
         c.PolicyID, c.EmployeeID, c.CertificateID,
         p.PaymentID, p.ReimbursedAmount, p.PercentageReimbursed,
         p.PaymentDate, p.AccountID
FROM     Claim c
LEFT JOIN Payout p ON c.PaymentID = p.PaymentID
WHERE    c.CertificateID = ?          -- the logged-in member's CertificateID
ORDER BY c.ClaimID;
```

### 7.3 Reference lists (dropdowns and names)

These fill the policy and provider dropdowns, and turn IDs into names on every
screen.

```sql
SELECT PolicyID, Description, EffectivePeriod, FamilyCoverage, CertificateID
FROM   InsurancePolicy
ORDER BY PolicyID;

SELECT ProviderID, Name, ComplyAgreement
FROM   ServiceProvider
ORDER BY ProviderID;

SELECT BenefitsID, BenefitCoverage, BenefitType, PolicyID
FROM   Benefits
ORDER BY BenefitsID;
```

### 7.4 Member: file a claim

The tables have no `AUTO_INCREMENT` (the IDs were kept as submitted), so the
app fetches the next free IDs first.

```sql
-- 1. Next free IDs (GET /api/next-ids/)
SELECT (SELECT COALESCE(MAX(ClaimID),   8000) + 1 FROM Claim)  AS next_claim_id,
       (SELECT COALESCE(MAX(PaymentID), 7000) + 1 FROM Payout) AS next_payment_id;
```

```sql
-- 2. Assign the claim to the adjuster with the fewest Pending claims.
--    LEFT JOIN keeps adjusters with no claims (count 0); ties go to the
--    lowest EmployeeID. Members never choose an adjuster.
SELECT   a.EmployeeID
FROM     Adjuster a
LEFT JOIN Claim c
       ON c.EmployeeID = a.EmployeeID
      AND c.ClaimStatus = 'Pending'
GROUP BY a.EmployeeID
ORDER BY COUNT(c.ClaimID) ASC, a.EmployeeID ASC
LIMIT 1;
```

```sql
-- 3. File it. One transaction inside the procedure: it checks the policy
--    exists, is the member's own, and is served by the provider, then
--    inserts the Claim (Pending, no payout, SubmissionDate = today) and its
--    ClaimDocument.
--    Arguments: ClaimID, ServiceDate, SubmittedTotal, ClaimantName,
--               ProviderID, PolicyID, EmployeeID, CertificateID, Receipt
CALL sp_FileClaim(?, ?, ?, ?, ?, ?, ?, ?, ?);

-- e.g. CALL sp_FileClaim(8004, '2026-11-28', 120.00, 'Siddharth Engineer',
--                        6001, 3001, 5002, 1001, 'RCPT-9004');
```

If two people file at the same moment and get the same `ClaimID`, the second
`CALL` fails with a duplicate key (errno 1062). The app then fetches a new ID
and tries once more.

### 7.5 Adjuster: "Review queue" screen

An adjuster sees only the claims assigned to them (`Claim.EmployeeID`). The
supporting lookups below are limited to those same claims.

```sql
-- The queue: claims assigned to this adjuster
SELECT   ClaimID, SubmissionDate, ServiceDate, ClaimStatus, SubmittedTotal,
         ClaimantName, PaymentID, ProviderID, PolicyID, EmployeeID, CertificateID
FROM     Claim
WHERE    EmployeeID = ?               -- the logged-in adjuster's EmployeeID
ORDER BY ClaimID;
```

```sql
-- Receipt and other documents for the selected claim
-- (none if the claim isn't assigned to this adjuster)
SELECT ClaimID, HealthCard, TestResults, Receipt, DiagnosisReport, Prescription
FROM   ClaimDocument
WHERE  ClaimID IN (SELECT ClaimID FROM Claim WHERE EmployeeID = ?)
  AND  ClaimID = ?;
```

```sql
-- "Pay to" choices: the bank accounts of the selected claim's policyholder.
-- First confirm the claim is assigned to this adjuster and find its holder;
-- no row means the API answers 404.
SELECT CertificateID
FROM   Claim
WHERE  EmployeeID = ? AND ClaimID = ?
LIMIT  1;

SELECT   AccountID, InstitutionNumber, TransferNumber, CertificateID
FROM     BankAccount
WHERE    CertificateID IN (SELECT CertificateID FROM Claim WHERE EmployeeID = ?)
  AND    CertificateID = ?            -- the holder found above
ORDER BY AccountID;
```

```sql
-- Payout details for an approved claim, again only within this adjuster's claims
SELECT PaymentID, ReimbursedAmount, PercentageReimbursed, PaymentDate, AccountID
FROM   Payout
WHERE  PaymentID IN (SELECT PaymentID FROM Claim
                     WHERE EmployeeID = ? AND PaymentID IS NOT NULL)
  AND  PaymentID = ?;
```

### 7.6 Adjuster: approve a claim

```sql
-- 1. The claim must be assigned to this adjuster; otherwise the API answers
--    403 claim_not_assigned and makes no CALL.
SELECT EmployeeID FROM Claim WHERE ClaimID = ? LIMIT 1;

-- 2. A free PaymentID (same statement as 7.4, step 1)
SELECT (SELECT COALESCE(MAX(ClaimID),   8000) + 1 FROM Claim)  AS next_claim_id,
       (SELECT COALESCE(MAX(PaymentID), 7000) + 1 FROM Payout) AS next_payment_id;

-- 3. Approve. One transaction inside the procedure: lock the claim row,
--    check it exists and is Pending, insert the Payout (PaymentDate = today),
--    link it to the claim and set the status to Approved.
--    Arguments: ClaimID, PaymentID, ReimbursedAmount, PercentageReimbursed, AccountID
CALL sp_ApproveClaim(?, ?, ?, ?, ?);

-- e.g. CALL sp_ApproveClaim(8003, 7003, 81.00, 90.00, 2003);
```

The app suggests the amount as submitted total × coverage percentage of the
policy's benefit. For the sample claim 8003 that is $90.00 × 90% = $81.00.
The adjuster can change it before approving.

### 7.7 Adjuster: reject a claim

```sql
-- 1. Same assignment check as approving
SELECT EmployeeID FROM Claim WHERE ClaimID = ? LIMIT 1;

-- 2. Reject: lock the row, check it exists and is Pending, set Rejected.
CALL sp_RejectClaim(?);

-- e.g. CALL sp_RejectClaim(8003);
```

### 7.8 After a write

After each `CALL`, the API reads the claim again with the matching `SELECT`
from 7.2 or 7.5, so the screen shows the stored result.

---

## 8. Errors raised by the database

The procedures and triggers raise errors with `SIGNAL SQLSTATE '45000'`. The
API turns each MySQL error number into an HTTP status, and shows the message
from the database on screen.

| MySQL errno | Raised by | Meaning | HTTP |
|---|---|---|---|
| 45001 | `sp_ApproveClaim`, `sp_RejectClaim` | Claim does not exist | 404 `claim_not_found` |
| 45002 | `sp_ApproveClaim`, `sp_RejectClaim` | Claim is not Pending | 409 `claim_not_pending` |
| 45003 | `sp_FileClaim` | Policy doesn't belong to the member filing | 403 `policy_not_owned` |
| 45004 | `sp_FileClaim` | Provider doesn't serve that policy | 400 `provider_not_serving_policy` |
| 45005 | `sp_FileClaim` | Policy does not exist | 400 `invalid_reference` |
| 1644 | the 4 triggers | Business rule broken (ISA overlap, Approved claim with no payout) | 422 `business_rule_violation` |
| 1062 | any `INSERT` | Primary key already used (e.g. two filings got the same ID) | 409 `duplicate_key` |
| 1452 | any `INSERT` | Foreign key points at nothing | 400 `invalid_reference` |
| 3819 | any write | A `CHECK` constraint failed (e.g. negative amount) | 400 `check_constraint_violated` |

---

## 9. Sample data (`seed.sql`)

This can be run again at any time: it empties the tables and reloads the same
rows inside one transaction.

```sql
USE Group12_InsuranceDB;

START TRANSACTION;

-- ---------------------------------------------------------------------
-- 0. Reset: delete in reverse dependency order
-- ---------------------------------------------------------------------
DELETE FROM ClaimDocument;
DELETE FROM Claim;
DELETE FROM Payout;
DELETE FROM ProvidesService;
DELETE FROM ServiceProvider;
DELETE FROM Benefits;
DELETE FROM InsurancePolicy;
DELETE FROM PremiumPayment;
DELETE FROM BankAccount;
DELETE FROM Beneficiary;
DELETE FROM Adjuster;
DELETE FROM PolicyHolder;
DELETE FROM EndUser;

-- ---------------------------------------------------------------------
-- 1. EndUser (ISA root) - inserted first
-- ---------------------------------------------------------------------
INSERT INTO EndUser (EndUserID, Email, FullName, PhoneNumber, DateofBirth) VALUES
(1, 'siddharth@example.com', 'Siddharth Engineer', '403-555-0101', '2004-03-15'),
(2, 'brian@example.com',     'Brian Chhan',        '403-555-0102', '2003-07-22'),
(3, 'tiffany@example.com',   'Tiffany Okura',      '403-555-0103', '2004-11-09'),
(4, 'amrita@example.com',    'Amrita Singh',       '403-555-0104', '1998-01-30'),
(5, 'david@example.com',     'David Lee',          '403-555-0105', '1990-06-18');

-- ---------------------------------------------------------------------
-- 2. Disjoint ISA split. Every EndUser is exactly one role:
--      PolicyHolders = EndUsers {1, 2, 3}
--      Adjusters     = EndUsers {4, 5}
--    No EndUser appears in both; trg_policyholder_not_adjuster and
--    trg_adjuster_not_policyholder would reject any overlap.
-- ---------------------------------------------------------------------
INSERT INTO PolicyHolder (CertificateID, Gender, EndUserID) VALUES
(1001, 'Male',   1),
(1002, 'Male',   2),
(1003, 'Female', 3);

INSERT INTO Adjuster (EmployeeID, EndUserID) VALUES
(5001, 4),
(5002, 5);

-- ---------------------------------------------------------------------
-- 3. Tables that depend on PolicyHolder
-- ---------------------------------------------------------------------
-- Beneficiary: composite PK (CertificateID, FullName)
INSERT INTO Beneficiary (CertificateID, FullName, RelationToPolicyholder, DateOfBirth, Gender) VALUES
(1001, 'Riya Engineer',   'Spouse',  '2005-09-12', 'Female'),
(1001, 'Nikhil Engineer', 'Sibling', '2008-02-28', 'Male'),
(1002, 'Mary Chhan',      'Parent',  '1970-12-01', 'Female'),
(1003, 'Ken Okura',       'Parent',  '1968-04-20', 'Male');

-- BankAccount: one per PolicyHolder
INSERT INTO BankAccount (AccountID, InstitutionNumber, TransferNumber, CertificateID) VALUES
(2001, '003', '12345', 1001),
(2002, '004', '23456', 1002),
(2003, '001', '34567', 1003);

-- PremiumPayment: composite PK (AccountID, PaymentDate)
INSERT INTO PremiumPayment (AccountID, PaymentDate, PaymentAmount) VALUES
(2001, '2026-01-01', 150.00),
(2001, '2026-02-01', 150.00),
(2002, '2026-01-01', 200.00),
(2003, '2026-01-01', 175.50);

-- InsurancePolicy
INSERT INTO InsurancePolicy (PolicyID, Description, EffectivePeriod, FamilyCoverage, CertificateID) VALUES
(3001, 'Standard Health Plan', '2026-01-01 to 2026-12-31', TRUE,  1001),
(3002, 'Dental Care Plan',     '2026-01-01 to 2026-12-31', FALSE, 1002),
(3003, 'Vision Care Plan',     '2026-01-01 to 2026-12-31', FALSE, 1003);

-- Benefits: at least one per policy
INSERT INTO Benefits (BenefitsID, BenefitCoverage, BenefitType, PolicyID) VALUES
(4001,  80.00, 'Prescription Drugs', 3001),
(4002, 100.00, 'Hospital Stay',      3001),
(4003,  70.00, 'Dental Cleaning',    3002),
(4004,  90.00, 'Eye Exam',           3003);

-- ---------------------------------------------------------------------
-- 4. Service providers and the M:N link to policies
-- ---------------------------------------------------------------------
INSERT INTO ServiceProvider (ProviderID, Name, ComplyAgreement) VALUES
(6001, 'Calgary General Hospital', TRUE),
(6002, 'Bright Smiles Dental',     TRUE),
(6003, 'ClearView Optometry',      FALSE);

-- ProvidesService: composite PK (PolicyID, ProviderID)
INSERT INTO ProvidesService (PolicyID, ProviderID) VALUES
(3001, 6001),
(3001, 6002),
(3002, 6002),
(3003, 6003);

-- ---------------------------------------------------------------------
-- 5. Payout before Claim (Claim holds the FK to Payout)
-- ---------------------------------------------------------------------
INSERT INTO Payout (PaymentID, ReimbursedAmount, PercentageReimbursed, PaymentDate, AccountID) VALUES
(7001, 240.00,  80.00, '2026-03-10', 2001),
(7002, 105.00,  70.00, '2026-03-15', 2002);
-- No payout for claim 8003: it is Pending (see section 6).

-- ---------------------------------------------------------------------
-- 6. Claim, then ClaimDocument
--    Approved claims (8001, 8002) have payouts, satisfying
--    trg_claim_approved_needs_payout_ins. 8003 is a genuine Pending claim
--    with PaymentID NULL, ready for sp_ApproveClaim in the demo.
-- ---------------------------------------------------------------------
INSERT INTO Claim (ClaimID, SubmissionDate, ServiceDate, ClaimStatus, SubmittedTotal,
                   ClaimantName, PaymentID, ProviderID, PolicyID, EmployeeID, CertificateID) VALUES
(8001, '2026-03-05', '2026-03-01', 'Approved', 300.00, 'Siddharth Engineer', 7001, 6001, 3001, 5001, 1001),
(8002, '2026-03-12', '2026-03-10', 'Approved', 150.00, 'Brian Chhan',        7002, 6002, 3002, 5002, 1002),
(8003, '2026-03-28', '2026-03-25', 'Pending',   90.00, 'Tiffany Okura',      NULL, 6003, 3003, 5001, 1003);

-- ClaimDocument: 1:1 with Claim
INSERT INTO ClaimDocument (ClaimID, HealthCard, TestResults, Receipt, DiagnosisReport, Prescription) VALUES
(8001, 'HC-1001', 'Bloodwork normal', 'RCPT-9001', 'Routine checkup',     'RX-5001'),
(8002, 'HC-1002', NULL,               'RCPT-9002', 'Dental cleaning',     NULL),
(8003, 'HC-1003', 'Vision 20/40',     'RCPT-9003', 'Prescription lenses', 'RX-5003');

COMMIT;
```
