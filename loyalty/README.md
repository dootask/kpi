# Customer Loyalty

Enterprise customer loyalty, immutable points ledger, coupon redemption, and anti-fraud workspace.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Customer Loyalty Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Version-Frozen Tier & Point Rules**: Configure tier thresholds, earn multipliers, rounding modes, daily/order caps, stacking priority, and expiry rules. Published versions freeze immutably without retroactively rewriting historical records.
- **Immutable Point Ledger & Balance Conservation**: Every balance change is persisted as an append-only ledger entry enforcing `opening + earned + reversed_in - spent - expired - reversed_out = closing`.
- **Idempotent Earning & Refund Reversals**: Order events enforce `(source_system, source_id, version)` uniqueness and `Idempotency-Key` replay safety (409 on payload mismatch). Refunds post linked counter-entries.
- **Atomic Coupon Redemption & Revocation**: Preview points, stock, per-member limits, and expiry before confirming; redemption deducts points and decrements coupon stock in one SQLite transaction. Revocations require reason and approver.
- **Approval-Gated Adjustments & Fraud Freeze**: Manual compensation requests stay pending until approved. Suspicious accounts are flagged and frozen for review rather than silently deleted.
- **Customer Consent & Privacy Governance**: Track loyalty, marketing, and analytics consents; mask sensitive fields by role; enforce formula-injection-safe CSV exports with fixed reporting denominator and timezone.
- **Idempotent Nightly Expiry**: Re-running expiry jobs after server restarts never double-deducts expired points.
