# Changelog

## 0.1.0

- Initial release of Leave Balance (`leave`):
  - Versioned leave policies with tenure tiers, hire/resign proration, calendar-year or anniversary cycles, carryover caps & expiry, comp-off multipliers, negative balance limits, pre-activation impact simulation, and `user > department > global` exception priority.
  - Work calendar with statutory holiday & compensatory workday import, standard/half-day/rotating/overnight shift segments, and minute-level leave duration calculation excluding rest days, holidays, breaks, and occupied slots with day-by-day explanations.
  - FEFO expiry bucket accounting supporting opening balance CSV import, manual grants, comp-off conversion, dual-review adjustments (strictly blocking self-review), hold/consume/release, partial & full refund without extending expired buckets, and year-end close dry-run & commit.
  - External approved leave CSV reconciliation with idempotent deduplication, exception/out-of-order queue, employee dispute workflow with workspace task creation, printable A4 personal statements, department balance & expiry reports, and team busy/free calendar.
