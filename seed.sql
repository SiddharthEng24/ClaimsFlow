-- =====================================================================
-- CPSC 471 - Group 12 - Claimsflow
-- Sample data for Group12_InsuranceDB
-- =====================================================================
-- Source: the sample INSERTs submitted in GPR3-Group12, adapted to the
-- current schema.sql:
--   * Claim column spelled ClaimantName (GPR3 had ClaimnantName).
--   * Claim 8003 is 'Pending' with PaymentID NULL, and payout 7003 is not
--     created. (GPR3 linked this Pending claim to payout 7003, which
--     credited an unapproved claim as reimbursed.) Claims 8001 and 8002 keep
--     their GPR3 payouts 7001 and 7002.
--   * GPR3's section 4 example UPDATE/DELETE statements are NOT included;
--     they are demonstrations, not seed data.
--
-- Run AFTER schema.sql:
--   mysql -u root -p < seed.sql
--
-- Re-runnable: it first empties every table (children before parents), so
-- running it resets the database to exactly this sample data. Any other rows
-- you have added are deleted.
--
-- Everything runs in one transaction. If any statement fails (FK, CHECK, or a
-- trigger SIGNAL), the mysql client stops and nothing is committed.
-- =====================================================================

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
