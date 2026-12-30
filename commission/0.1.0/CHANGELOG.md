# Changelog

## 0.1.0
- Initial release of Sales Commission workspace.
- Added configurable commission plans (deal / invoice / receipt basis, tax & cost deductions, gross margin threshold, progressive vs retroactive cliff tiers, deal-pool vs personal-cumulative split modes, cap/floor, probation multiplier, version cloning, and historical plan simulation).
- Added integer-cent and basis-point precision calculation engine with Largest Remainder split allocation (sum = 10000 bps), segmented partial receipt recognition, cross-period refund clawback under frozen plan snapshots, negative carry-forward, and full per-entry formula audit trails.
- Added UTF-8 BOM CSV import with source-number deduplication, exception queue for missing owners/costs, dispute/appeal workflow with workspace task escalation (without exposing income amounts), supervisor approval, immutable financial lock, formula-safe payroll CSV export, and single-person A4 statement printing.
