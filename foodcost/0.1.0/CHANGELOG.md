# Changelog

## 0.1.0

- Initial release of Food Cost managerial costing and variance workbench.
- Ingredient master with strict cross-dimension unit conversion blocking and versioned net-yield rates (`0 < y <= 100%`).
- Recipe & subrecipe version lifecycle (`draft -> reviewing -> approved -> active -> superseded`) with DFS cycle detection, exact BigInt rational cost expansion, food vs. packaging variable cost separation, and rounding residual disclosure.
- Period weighted-average pricing (excluding `transfer_out` from denominator, marking missing prices as `unknown` rather than `0`) and read-only What-If cost/margin simulator.
- POS sales CSV preview/commit with `source_key` deduplication, post-prep refund vs. pre-prep cancel semantics, dish code mappings, and blocked-code closing gate.
- Period usage conservation (`actual = open + receipts + in - return - out - close`; `unexplained = actual - theory - known` with negative variances preserved), atomic concurrent-safe period close with frozen snapshots, post-close adjustments, CSV export with formula-injection protection, and bilingual AI knowledge base.
