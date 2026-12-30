# Changelog

## 0.1.0

- Initial release of Bank Reconciliation (`reconcile`).
- Multi-entity / multi-account / multi-currency bank, payment, and open-item CSV/XLSX import with GB18030/UTF-8 BOM detection, mapping templates, opening+net=closing validation, and duplicate file/transaction protection.
- Explainable matching engine (1:1, 1:N, N:1, partial settlement, fee/refund/rounding classification, bounded combo search, tie & non-zero variance auto-post guard).
- Dual-pane reconciliation workbench, claiming & aging workflow, internal transfer pairing, reversal entries, and optimistic concurrency guard.
- Balance reconciliation statement, strict period close & audited reopen, formula-safe CSV/XLSX export, A4 review print with masked account numbers, OpenAPI 3.1 spec, and bilingual AI knowledge base.
