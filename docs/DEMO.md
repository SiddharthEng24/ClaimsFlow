# Claimsflow demo script

For the group demo with the TA. Setup and logins are in the [README](../README.md).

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
