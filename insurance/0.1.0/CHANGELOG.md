# Changelog

## 0.1.0 - 2026-12-29

### Added
- Initial release of the Enterprise Insurance Claims Workbench powered by MoonBit 1.0 Native single-binary backend and React 19 + Vite SPA.
- Policy terms, coverage limits, endorsements, and non-destructive term renewals; expired policies never block in-term incident claims, and out-of-term incidents are flagged for manual review without automatic denial.
- Multi-policy incident coverage preview, versioned claim documents with immutable submission manifests, supplement requests, and timezone-aware manually verified deadlines with extension history.
- Transparent recovery estimator (`Estimate Pending Insurer Determination` / `Manual Assessment Required` for complex deductible orders) that never reserves policy limits.
- Dual-review settlement confirmation with SQLite atomic limit ledger consumption and over-limit anomaly preservation (`pending_limit_exception`).
- Phased payout receipt verification with bank `source_key` deduplication, strict separation of payout vs. fee ledgers, bounded reversals without automatic limit restoration, dispute retention holds, gated closures, and reopens.
- Isolated injury and beneficiary privacy authorization enforced across lists, details, downloads, CSV exports, and AI assistant requests.
- OpenAPI 3.1 specification and bilingual (`zh`/`en`) AI knowledge base.
