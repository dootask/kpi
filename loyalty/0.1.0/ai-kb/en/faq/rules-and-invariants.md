# Loyalty Invariants & AI Prohibitions

## Core Invariants

1. **Balance Conservation**: Every account balance is computed strictly from posted immutable ledger entries: `opening + earned + reversed_in - spent - expired - reversed_out = closing`. Direct balance overwrites are forbidden.
2. **Idempotent Earning**: Source events enforce unique `(source_system, source_id, version)` plus `Idempotency-Key` replay safety (same key + same payload returns original response; mismatched payload returns `409 Conflict`).
3. **Linked Refund Reversals**: Refunds and cancellations always append a linked counter-entry instead of deleting or editing prior earn records.
4. **Atomic Redemptions**: Point deduction, coupon stock decrement (`total = reserved + redeemed + remaining`), and voucher generation execute in a single SQLite transaction; any validation failure rolls back completely.
5. **Approval-Gated Adjustments**: Manual point compensations remain `pending_approval` and never affect balances until explicitly approved by an authorized approver.
6. **Frozen Rule Versions & Tier Snapshots**: Published rules are immutable; tier evaluation uses cycle snapshots without retroactively altering historical ledgers.
7. **Idempotent Expiry Jobs**: Nightly expiry tracks per-lot expired amounts and unique source keys so restarting or re-running the job never double-deducts points.
8. **Fraud Freeze Without Silent Deletion**: Suspicious accounts are flagged and frozen pending review while preserving full ledger history.
9. **Consent & Privacy Controls**: Consent withdrawal takes effect immediately; sensitive fields are masked by role and CSV exports neutralize spreadsheet formulas while recording reporting date and timezone.

## AI Assistant Boundaries

- **Allowed**: Read-only queries, running `earn-preview` and `redemptions/preview` simulations, explaining ledger history, and drafting customer support replies.
- **Prohibited**: Directly deducting or granting points, issuing or revoking coupons, approving adjustments, unfreezing accounts, or publishing/editing rules.
