---
id: access-review-faq-drift-expiry-en
locale: en
feature: drift-expiry-recovery
related_tools:
  - previewPermissionDrift
  - getPermissionReviewMetrics
last_verified: 2026-12-29
---

# FAQ: Permission Drift, Exception Expiry, Partial Snapshots, and Close Gates

## Role Prerequisites
- Designed for campaign owners, audit observers, and administrators reviewing metric denominators and recovery workflows.

## Frequently Asked Questions
1. **Does permission drift during an active review change the original campaign denominator?**
   - No. Call `previewPermissionDrift` to detect newly granted or escalated permissions and launch a dedicated supplemental review; the original campaign's `frozenGrantCount` remains immutable.
2. **Why is closing blocked even when review coverage reaches 100%?**
   - `getPermissionReviewMetrics` reports review coverage and revocation completion independently. If 5/5 items are decided (100%) while only 1/2 revocations are independently verified (50%), closing returns `422` with `blockingItems`. Unfinished campaigns must be formally aborted instead of closed.
3. **What happens when a time-boxed external consultant exception expires?**
   - The system never modifies external directories automatically; startup and periodic sweeps mark the exception `expired` and create **exactly one** deduplicated supplemental review.
4. **Can an absent row in a partial snapshot prove that access was revoked?**
   - No. When `isComplete: false` (e.g., a single-department export), missing records are strictly classified as `unknown`, never `verified` or `revoked`.

## Example Input & Expected Output
- **Input**: Call `getPermissionReviewMetrics` with `campaign_id = cmp-2027-q1`.
- **Expected**: Returns separated `reviewCoverageRate`, `revocationCompletionRate`, `driftDenominator`, and anomaly counts.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Direct database edits to hide unverified revocations or rewrite historical denominators.
- **Counterexample**: Repeated expiry sweeps after service restart still keep exactly one supplemental review for Bai Lan's expired exception.
