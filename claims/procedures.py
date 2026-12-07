"""Claim write workflow: stored-procedure calls through a raw DB cursor.

Per CLAUDE.md, writes go through sp_FileClaim / sp_ApproveClaim /
sp_RejectClaim, never the ORM. The exact SQL each endpoint runs is defined
here as constants; parameters are bound by the driver (%s placeholders), never
string-formatted into the SQL.

Errors raised by MySQL (trigger SIGNALs, FK / CHECK / duplicate-key
violations) are converted into ``ProcedureError`` with an HTTP status and the
original MySQL message, so business-rule violations reach the client instead
of becoming a 500.
"""
from django.db import DatabaseError, connection

# ---------------------------------------------------------------------------
# The SQL each endpoint runs
# ---------------------------------------------------------------------------
SQL_FILE_CLAIM = "CALL sp_FileClaim(%s, %s, %s, %s, %s, %s, %s, %s, %s)"
SQL_APPROVE_CLAIM = "CALL sp_ApproveClaim(%s, %s, %s, %s, %s)"
SQL_REJECT_CLAIM = "CALL sp_RejectClaim(%s)"

# Adjuster for a new claim: the one with the fewest Pending claims right now.
# LEFT JOIN keeps adjusters with no claims at all (count 0), so they are picked
# first; ties go to the lowest EmployeeID (any tie-break is acceptable).
# Not locked: two claims filed at the same instant may land on the same
# adjuster, which only skews the balance by one.
SQL_PICK_ADJUSTER = """
    SELECT   a.EmployeeID
    FROM     Adjuster a
    LEFT JOIN Claim c
           ON c.EmployeeID = a.EmployeeID
          AND c.ClaimStatus = 'Pending'
    GROUP BY a.EmployeeID
    ORDER BY COUNT(c.ClaimID) ASC, a.EmployeeID ASC
    LIMIT 1
"""

# ---------------------------------------------------------------------------
# MySQL error number -> (HTTP status, error code)
# ---------------------------------------------------------------------------
MYSQL_ERRORS = {
    # Precondition SIGNALs raised inside sp_ApproveClaim / sp_RejectClaim
    # (SQLSTATE '45000' with a custom MYSQL_ERRNO, see schema.sql). The
    # procedure checks the claim under a row lock, so it is the source of truth.
    45001: (404, 'claim_not_found'),
    45002: (409, 'claim_not_pending'),
    # Precondition SIGNALs raised inside sp_FileClaim.
    45003: (403, 'policy_not_owned'),
    45004: (400, 'provider_not_serving_policy'),
    45005: (400, 'invalid_reference'),        # policy does not exist
    # SIGNAL SQLSTATE '45000' without a custom errno: the business-rule triggers.
    1644: (422, 'business_rule_violation'),
    1062: (409, 'duplicate_key'),             # primary key / UNIQUE already exists
    1452: (400, 'invalid_reference'),         # FK target does not exist
    3819: (400, 'check_constraint_violated'), # CHECK constraint failed
    1048: (400, 'missing_value'),             # NOT NULL column given NULL
    1406: (400, 'invalid_value'),             # data too long for column
    1264: (400, 'invalid_value'),             # numeric value out of range
    1292: (400, 'invalid_value'),             # incorrect date / value
    1366: (400, 'invalid_value'),             # incorrect value for column type
}


class ProcedureError(Exception):
    def __init__(self, status, code, message, mysql_errno=None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.mysql_errno = mysql_errno

    def as_response_data(self):
        data = {'error': self.code, 'message': self.message}
        if self.mysql_errno is not None:
            data['mysql_errno'] = self.mysql_errno
        return data


def run_write(sql, params):
    """Execute one write statement (normally a CALL) on a raw cursor.

    Known MySQL errors become ProcedureError; anything unexpected is re-raised
    and surfaces as a normal 500.

    The procedures open their own START TRANSACTION, which in MySQL implicitly
    commits any outer transaction, so Django's transaction.atomic() cannot
    protect them. All three roll themselves back on error (EXIT HANDLER ...
    ROLLBACK; RESIGNAL in schema.sql). The explicit ROLLBACK here is a
    defensive no-op for them, kept for any future statement that does not
    clean up after itself.
    """
    try:
        with connection.cursor() as cursor:
            cursor.execute(sql, params)
            # A CALL can return extra (empty) result sets; drain them so the
            # connection is ready for the next statement.
            while cursor.nextset():
                pass
    except DatabaseError as exc:
        with connection.cursor() as cursor:
            cursor.execute('ROLLBACK')
        errno, message = _mysql_error(exc)
        if errno in MYSQL_ERRORS:
            status, code = MYSQL_ERRORS[errno]
            raise ProcedureError(status, code, message, errno) from exc
        raise


def _mysql_error(exc):
    """Django wraps MySQLdb errors; args are (errno, message)."""
    args = getattr(exc, 'args', ())
    if len(args) >= 2 and isinstance(args[0], int):
        return args[0], str(args[1])
    return None, str(exc)


# ---------------------------------------------------------------------------
# One function per procedure. No app-layer pre-checks: the procedures
# validate the claim themselves (locked, inside their transaction).
# ---------------------------------------------------------------------------
def pick_adjuster():
    """EmployeeID of the least-loaded adjuster (fewest Pending claims)."""
    with connection.cursor() as cursor:
        cursor.execute(SQL_PICK_ADJUSTER)
        row = cursor.fetchone()
    if row is None:
        raise ProcedureError(503, 'no_adjuster_available',
                             'No adjuster is available to review this claim. Please try again later.')
    return row[0]


def file_claim(d):
    """Files a claim; ``d['adjuster']`` must already be set (see pick_adjuster)."""
    run_write(SQL_FILE_CLAIM, [
        d['claim_id'], d['service_date'], d['submitted_total'], d['claimant_name'],
        d['provider'], d['policy'], d['adjuster'], d['policyholder'], d.get('receipt'),
    ])


def approve_claim(claim_id, d):
    run_write(SQL_APPROVE_CLAIM, [
        claim_id, d['payment_id'], d['reimbursed_amount'], d['percentage_reimbursed'],
        d['bank_account'],
    ])


def reject_claim(claim_id):
    run_write(SQL_REJECT_CLAIM, [claim_id])
