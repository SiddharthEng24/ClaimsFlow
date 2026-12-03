-- =====================================================================
-- CPSC 471 - Group 12 - Claimsflow
-- Siddharth Engineer, Brian Chhan, Tiffany Okura
-- Insurance Claims Database - Full SQL build script
-- Target DBMS: MySQL 8.0.16+ (CHECK constraints + SIGNAL required)
-- =====================================================================
-- This script is the single source of truth for the database. Running it
-- builds everything: tables, constraints, indexes, views, stored
-- procedures, and triggers. Django sits on top as a thin API layer with
-- unmanaged models (managed = False) and raw SQL, so the SQL below is
-- what actually runs and what gets graded.
--
-- Every change from the submitted GPR3 DDL is recorded in CHANGELOG.md.
-- =====================================================================

DROP DATABASE IF EXISTS Group12_InsuranceDB;
CREATE DATABASE Group12_InsuranceDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE Group12_InsuranceDB;

-- =====================================================================
-- 1. TABLES  (created in dependency order)
-- =====================================================================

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

-- =====================================================================
-- 2. INDEXES  (on non-FK columns we filter/sort on; InnoDB already
--    indexes FK columns automatically)
-- =====================================================================
CREATE INDEX idx_claim_status       ON Claim (ClaimStatus);
CREATE INDEX idx_claim_submitdate   ON Claim (SubmissionDate);
CREATE INDEX idx_payout_paymentdate ON Payout (PaymentDate);

-- =====================================================================
-- 3. VIEWS  (used by the reporting endpoints instead of ORM queries)
-- =====================================================================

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

-- =====================================================================
-- 4. STORED PROCEDURES  (the write workflow lives in SQL)
-- =====================================================================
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

-- =====================================================================
-- 5. TRIGGERS  (business rules enforced in the database)
-- =====================================================================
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

-- =====================================================================
-- End of build script. Seed data is loaded separately (Django fixture
-- or a seed.sql), not from this file.
-- =====================================================================
