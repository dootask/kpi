# Bank Reconciliation

A multi-entity, multi-account bank and payment statement reconciliation workspace designed to replace manual spreadsheets. Cashiers import statements, sales members claim assigned receipts, accountants match and classify variances, and finance supervisors review and lock periods.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Bank Reconciliation Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Multi-Source Statement Import**: Import CSV (UTF-8 / UTF-8 BOM / GB18030 auto-detection) and XLSX files for bank accounts, payment platforms, and business open items. Supports header skipping, debit/credit dual columns, summary cleaning, reusable mapping templates, pre-import validation, `Opening + Net Inflow = Closing` verification, and duplicate file / bank transaction ID protection.
- **Transparent Matching Engine**: Scores candidates across transaction numbers, counterparty aliases, amounts, date windows, and business references in memos. Supports 1:1, 1:N, N:1, partial settlement, cross-day settlement, and categorized adjustments (bank fees, refunds, rounding, FX variance). Enforces same-currency matching with bounded combination search (max 20 candidates / up to 4 items / time-boxed) and blocks automatic posting on ties or non-zero variances.
- **Dual-Pane Reconciliation Workbench**: Batch-confirm unique zero-variance candidates, split allocations, undo via counter-entries (reversals), pair inter-account internal transfers without counting revenue, carry over cross-period items, and enforce balance invariants with optimistic concurrency control.
- **Claiming & Aging**: Assign unclaimed inflows to business owners via the organization picker, track aging buckets, record notes, and escalate overdue items into tasks.
- **Period Close & Reporting**: Generate balance reconciliation statements, unmatched snapshots, aging summaries, variance explanations, strict period locking (blocks close on even 1 cent opening mismatch or unbalanced totals), audited reopen / next-period reversal, formula-injection-safe CSV/XLSX exports, and A4 review printing with masked bank account numbers.
