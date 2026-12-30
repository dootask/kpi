---
id: adjustments-close-recovery-en
locale: en
feature: variance-and-recovery
related_tools:
  - listCashDifferences
  - listCashAdjustments
  - listCashReversals
  - listAuditEvents
last_verified: 2027-02-01
---

# FAQ: Variance Adjustments, Post-Close Amendments, Reversals & Recovery

## 1. What if a blind count is short by 10.00? Can we edit denomination lines?
No. Sealed denomination lines are immutable. Keep the true physical count and open `-10.00` shortage record, submit an adjustment request with explanation, and have an independent reviewer (distinct from requester) approve it. Approval atomically posts a `-10.00` adjustment entry so book balance matches physical cash before closing. Check status via `listCashDifferences` and `listCashAdjustments`.

## 2. How do we handle late cash discovered after a shift is already closed?
Closed shifts can never be reopened or mutated. Post a post-close amendment inside the **current active shift** referencing `original_shift_id`. The closed shift's historical daily report balance remains intact while the current shift reflects the adjustment.

## 3. How do we fix a mistyped posted entry?
Posted entries cannot be edited or deleted. Submit a reversal request (cumulative reversals cannot exceed original amount, otherwise 422 `REVERSAL_EXCEEDS_ORIGINAL`). Upon independent reviewer approval, the system atomically posts a signed reversal entry. Track via `listCashReversals`.

## 4. How is balance integrity verified after an unexpected restart?
All mutations execute inside atomic SQLite WAL transactions with append-only entries in `listAuditEvents`. Supervisors can run balance cache rebuild checks against shift openings and valid entries.

## Prohibited Actions
- AI must never post entries, approve adjustments/reversals, or close shifts.
- Requesters can never self-approve adjustments or reversals.
