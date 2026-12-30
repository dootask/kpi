# Leave Balance

Enterprise leave entitlement and balance ledger synced with your workspace organization directory. Replace brittle spreadsheets with auditable, minute-accurate leave accounting.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Leave Balance Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Versioned Policy Engine**: Configure leave types (annual, comp-off, sick, personal, etc.), tenure tiers, mid-year hire/resignation proration, calendar-year or anniversary cycles, lump-sum or monthly accrual, probation locks, carryover caps & expiry, comp-off multipliers, and negative balance limits. Simulate employee impact before activating a new version; exceptions follow strict priority (`user > department > global`), and closed periods are never retroactively recalculated.
- **Work Calendar & Minute-Level Shift Calculator**: Import statutory holidays and compensatory workdays, configure standard, half-day, rotating, and overnight shift segments. Leave simulations calculate down to the minute while automatically excluding rest days, statutory holidays, breaks, and already-occupied periods—with day-by-day explanations.
- **FEFO Bucket Ledger & Lifecycle**: Track opening balances, grants, comp-off conversions, and carryover as individual expiry buckets. Deductions allocate strictly in First-Expiring-First-Out (FEFO) order through `Hold -> Consume / Release` and `Partial / Full Refund`. Refunding or releasing an expired bucket never extends its lifespan—expired minutes are immediately recorded as lapsed.
- **Dual-Review Adjustments**: HR can initiate manual balance adjustments; a separate reviewer must approve or reject them. Self-review by the initiator is strictly blocked by the server.
- **External Reconciliation & Exception Queue**: Import approved leave records via CSV with idempotent `(source_system, external_id, external_version)` deduplication. Out-of-order events, insufficient balances, resigned employees, and unmatched accounts route to an exception queue instead of silently overdrafting.
- **Team Calendar, Disputes & Statements**: View team busy/free availability (calendar grid on desktop, agenda stream on mobile) without exposing private leave reasons. Employees can print A4 personal statements and raise disputes that can be converted into workspace tasks.
- **Year-End Close & Expiry Alerts**: Preview carryover and expiry impact via dry-run before committing a period close, and send configurable 30/7/1-day expiry reminders.
