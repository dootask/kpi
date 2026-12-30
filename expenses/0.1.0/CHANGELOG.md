## 0.1.0 (2026-12-26)

- Initial release of **Expenses & Budgets** (`expenses`) for DooTask v2.
- **Full Expense Claim Lifecycle**: Draft -> Pending Approval -> Approved (Awaiting Payout) -> Paid / Rejected with multi-line items, VAT price/tax separation, and deductible input tax calculation.
- **Global Invoice Duplicate Lock**: Atomic SQLite unique index and transaction check across all claims returning HTTP 409 `INVOICE_DUPLICATE` with existing claim reference.
- **Expense Policy Soft Warnings**: Configurable per-item / daily spending limits per category with highlighted over-limit badges and required over-limit explanations.
- **Advance Loans & Offsetting**: Independent advance loan requests (approve + disburse) with automatic claim offsetting to compute exact company payout or employee refund net amounts.
- **Department & Project Budget Pools**: Sync DooTask projects or configure department/custom budgets by month/quarter/year with real-time frozen, spent, available, and warning threshold progress tracking.
- **Multi-level Approval & Finance Batch Payout**: Serial multi-approver workflow with transfer/reject/resubmit timeline, batch payout creation with bank receipt number, and DooTask bot notifications & live menu badges.
- **A4 Print Cover & Dual-Sheet Excel Export**: Browser-ready A4 cover sheet with Chinese RMB uppercase, plus lazy-loaded `.xlsx` export (Expense & VAT Input Tax Ledger + Bank Batch Transfer Sheet) via 60s one-time short links.
- **100% MoonBit 1.0 Native Backend**: Single static binary on distroless with SQLite WAL and pre-compressed `.br`/`.gz` SPA hosting.
