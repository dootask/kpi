# Sales Commission

An enterprise sales commission calculation and settlement workspace designed to replace fragile multi-sheet spreadsheets with deterministic, auditable, cent-accurate commission accounting.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Sales Commission Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Flexible Commission Plans & Simulation**: Configure rules by member, team, department, or product category with effective dates; select deal, invoice, or receipt recognition basis; configure tax deduction, cost & gross-margin thresholds, fixed bonuses, **progressive tiered** vs **retroactive cliff** curves, cap/floor limits, and probation multipliers. Clone plan versions and simulate historical period impact before publishing.
- **Orders, Splits & CSV Import**: Import order lines, installment receipts, and refunds via UTF-8 BOM CSV with strict source-number deduplication. Freeze attribution timestamps, enforce multi-owner basis-point splits summing strictly to `10,000 bps` (100%) using the Largest Remainder Method + deterministic user order, and route incomplete rows (missing owner or cost) to the Exception Queue.
- **Zero-Drift Integer Calculation Engine**: Every amount is computed in integer cents and integer basis points—eliminating floating-point rounding drift. Track `Estimated → Payable → Frozen` stages with full per-entry formula and triggered-tier explanations, segmented partial receipt recognition, cross-period refund clawbacks under frozen original-order rules (capped at original cumulative earnings), and negative carry-forward.
- **Settlement, Disputes & Privacy Isolation**: Sales representatives review only their own earnings (strict server-side privacy isolation), confirm statements (with undisputed lines settling first), submit disputes with evidence, and print single-person single-period A4 statements. Supervisors approve, independent finance reviewers permanently lock snapshots, payroll exports formula-injection-safe mapped CSVs, and payout receipts close the loop.
