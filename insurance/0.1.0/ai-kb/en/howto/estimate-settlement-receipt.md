---
id: insurance-howto-estimate-settlement-receipt
locale: en
feature: estimate-settlement-receipt-conservation
related_tools:
  - previewInsuranceRecovery
  - getInsuranceClaim
  - getInsuranceMetrics
last_verified: 2026-12-29
---

# Transparent Estimates, Dual-Review Settlements, and Phased Payout Verification

## Role Preconditions
- Handlers run estimates and draft insurer offers; independent reviewers confirm settlements and limit consumption; finance verifiers confirm phased payout receipts.

## Calculation & Conservation Invariants
1. **Transparent Estimate**: Default formula `max(0, eligible_loss - fixed_deductible) * payout_ratio`, capped by per-event, sublimit, and aggregate remaining limits. Example: `SG-2027-004` (50,000 - 1,000) * 80% = 39,200, capped at remaining aggregate 30,000 -> displays "Estimate Pending Insurer Determination" and never reserves limits or creates receipts.
2. **Manual Assessment Boundary**: Non-standard deductible orderings return `manual_assessment_required: true` and `estimated_minor: null` instead of fabricated precision.
3. **Atomic Limit Consumption**: Dual-review confirmation (drafter != confirmer) backed by an insurer document checks remaining limits atomically in SQLite. External settlements exceeding local remaining limits are preserved as `pending_limit_exception` without tampering with policy ceilings.
4. **Phased Receipts & Receivable Conservation**: `Receivable = Confirmed Settlement Net - Verified Payout Net - Approved Waiver`. Verifying receipts settles receivables only and never double-consumes policy limits. Payouts and claim fees are tracked separately; unique bank `source_key` prevents duplicate accounting.

## Example & Expected Result
- Input: Call `previewInsuranceRecovery` with `id: "clm_sg2027_004"`.
- Expected: Returns `before_cap_minor: 3920000`, `estimated_minor: 3000000`, `binding_cap_reason: "aggregate_limit"`, and the estimate disclaimer.

## Failure & Recovery
- Concurrent over-limit confirmation returns `409 LIMIT_EXCEEDED_EXCEPTION` while preserving the external fact for endorsement/attribution review.
- Duplicate bank `source_key` returns `409 DUPLICATE_RECEIPT_SOURCE_KEY`.

## Forbidden Actions & Redacted Counterexample
- AI assistants are strictly forbidden from confirming settlements, consuming limits, or verifying receipts. Reversals never auto-restore policy limits.
- Redacted example: Record sanitized bank reference keys (e.g. `BANK-20270316-004-A`) without exposing full banking credentials.
