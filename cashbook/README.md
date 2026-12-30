# Cashbook & Blind Count

A physical cash register, blind denomination counting, shift handoff, variance review, and in-transit cash transfer workbench designed for retail stores, petty cash custodians, cash supervisors, and independent reviewers.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Cashbook & Blind Count Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Single-Currency Cash Locations & Opening Handoff**: Manage tills, store safes, and treasury vaults with currency-locked denomination templates and opening balance linkage to the previous closed shift. Only one active shift is allowed per location.
- **Exact Minor-Unit Cash Ledger**: Record physical cash receipts, refunds, cash payouts, petty cash top-ups, and safe drops using signed integers (no floating-point rounding). Automatically deduplicates by source system + source key and rejects electronic payment entries. Posted entries are immutable; mistakes go through independent reversal approval.
- **Strict Blind Denomination Counting & Dual-Signer Handoff**: Cashiers enter note/coin quantities before book balances are disclosed. Book amounts and aggregate totals are strictly hidden from cashiers until the first round is sealed. Supervisors can request recounts as new rounds without overwriting prior rounds. Closing requires dual signatures from two distinct people.
- **Independent Variance Review**: Shortages and overages are tracked transparently with evidence and reason codes. Approved overage/shortage adjustments post dedicated adjustment entries without altering counted physical quantities; requesters cannot self-approve.
- **Conserved In-Transit Cash Transfers**: Move cash between tills, safes, and treasury with conservation invariant `sent = received + returned + loss + outstanding` and optimistic-lock concurrency protection against double receipt. Cross-currency transfers or netting are forbidden.
- **Daily Cash Reports & Post-Close Amendments**: View currency-segregated daily reports, transit/variance aging, CSV import/export, and audit logs. Late entries for closed shifts are recorded as amendments in the current active shift referencing the original shift without altering closed history.
