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

# Pre-check used by approve/reject (see claim_status below).
SQL_CLAIM_STATUS = "SELECT ClaimStatus FROM Claim WHERE ClaimID = %s"

# ---------------------------------------------------------------------------
# MySQL error number -> (HTTP status, error code)
# ---------------------------------------------------------------------------
MYSQL_ERRORS = {
    1644: (422, 'business_rule_violation'),   # SIGNAL SQLSTATE '45000' from a trigger/procedure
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
    protect them. If a statement inside a procedure fails after an earlier one
    succeeded (e.g. sp_ApproveClaim's Payout INSERT went through but its
    UPDATE failed), the procedure exits with its transaction still open, so
    we ROLLBACK explicitly to discard the partial work.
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


def claim_status(claim_id):
    """Return the claim's current status, or None if the claim does not exist."""
    with connection.cursor() as cursor:
        cursor.execute(SQL_CLAIM_STATUS, [claim_id])
        row = cursor.fetchone()
    return row[0] if row else None


def require_pending(claim_id, action):
    """Guard for approve/reject.

    sp_ApproveClaim / sp_RejectClaim do not check the claim themselves:
    approving a missing ClaimID would still INSERT and COMMIT an orphan Payout,
    and re-approving would create a second payout and orphan the first. Until
    those checks live in the procedures (a schema.sql change), the API refuses
    anything that is not an existing Pending claim.
    """
    status = claim_status(claim_id)
    if status is None:
        raise ProcedureError(404, 'claim_not_found', f'Claim {claim_id} does not exist.')
    if status != 'Pending':
        raise ProcedureError(409, 'claim_not_pending',
                             f'Claim {claim_id} is {status}; only Pending claims can be {action}.')


# ---------------------------------------------------------------------------
# One function per procedure
# ---------------------------------------------------------------------------
def file_claim(d):
    run_write(SQL_FILE_CLAIM, [
        d['claim_id'], d['service_date'], d['submitted_total'], d['claimant_name'],
        d['provider'], d['policy'], d['adjuster'], d['policyholder'], d.get('receipt'),
    ])


def approve_claim(claim_id, d):
    require_pending(claim_id, 'approved')
    run_write(SQL_APPROVE_CLAIM, [
        claim_id, d['payment_id'], d['reimbursed_amount'], d['percentage_reimbursed'],
        d['bank_account'],
    ])


def reject_claim(claim_id):
    require_pending(claim_id, 'rejected')
    run_write(SQL_REJECT_CLAIM, [claim_id])
