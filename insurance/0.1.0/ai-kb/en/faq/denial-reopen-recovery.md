---
id: insurance-faq-denial-reopen-recovery
locale: en
feature: dispute-closure-reopen-retention
related_tools:
  - getInsuranceClaim
  - getInsuranceMetrics
  - listInsuranceClaims
last_verified: 2026-12-29
---

# FAQ: Disputes, Reversals, Over-Limit Exceptions, Retention Holds, and Reopens

## Role Preconditions
- Handlers, independent claim reviewers, finance verifiers, and administrators.

## Frequently Asked Questions
1. **Does a payout reversal automatically restore policy limits?**
   - No. Reversals are capped by the original verified payout amount, increase the claim's outstanding receivable (blocking `settled` closure), and never automatically restore consumed limits.
2. **Are denied or withdrawn claims counted in recovered totals?**
   - No. `getInsuranceMetrics` separates `settled`, `denied`, and `withdrawn` closures; denied and withdrawn cases are excluded from recovered amounts.
3. **Are claim files protected during a dispute?**
   - Yes. Opening a dispute automatically places an active `retention_hold` so cleanup jobs skip all evidence linked to that claim.
4. **Can a closed claim be reopened with new evidence?**
   - Yes. Independent reviewer approval creates a `claim_reopens` record referencing the original closure conclusion while keeping previously consumed limits intact.

## Example & Expected Result
- Input: Call `getInsuranceMetrics`.
- Expected: Returns currency-grouped limits, confirmed settlements, net payouts, receivables, limit exceptions, and separate closure counts.

## Failure & Recovery
- Attempting `settled` closure when receivable > 0 returns `409 RECEIVABLE_NOT_ZERO`. Resolve outstanding receivables before closing.

## Forbidden Actions & Redacted Counterexample
- AI assistants must never adjudicate claims, accept settlement offers, close claims, or release retention holds.
- Redacted example: Use fictional reference IDs such as `FY-2027-006` in documentation and tests.
