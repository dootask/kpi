# Food Cost

Managerial food cost and usage variance workbench for restaurants and multi-store kitchen operations.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Food Cost Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Scope & Boundaries

- **Core workflow**: Ingredient master & unit/density conversions → Net-yield versions → Recipes & subrecipes (bounded recursion with cycle detection) → Period weighted-average pricing & What-If margin simulations → POS sales import & dish mappings → Actual vs. theory usage variance conservation → Independent period closing & post-close adjustments.
- **Managerial costing boundary**: Analyzes standard food cost, packaging/variable costs, and usage variances without deducting warehouse inventory, issuing purchase orders, processing POS payments, or generating statutory accounting entries. Standard food cost rate does not include rent or labor and is never presented as net profit margin.

## Key Invariants

- **Net yield**: `0 < y <= 100%`; `gross = net / y`. Cross-dimension unit conversions (e.g. `L` ↔ `kg`) are strictly blocked unless an ingredient-specific conversion is configured.
- **Weighted average price**: `(opening + receipts + transfer_in - purchase_return) / (opening_qty + receipts_qty + transfer_in_qty - purchase_return_qty)`. `transfer_out` never enters the weighted-average denominator. Missing prices are flagged `unknown`, never `0`.
- **Conservation**: `actual = opening + receipts + transfer_in - purchase_return - transfer_out - closing`; `unexplained = actual - theory - known_uses`. Known uses (`waste`, `staff_meal`, `tasting`, `promo_sample`) are attributions of actual usage and are never subtracted from actual usage again. Negative unexplained variances are preserved for investigation and never clamped to zero.
- **Period immutability**: Closed periods freeze recipe cost snapshots and cannot be overwritten; corrections are recorded via linked adjustments in an open current period.

## Tech Stack

- Backend: MoonBit 1.0 Native single binary + SQLite (WAL, foreign keys, optimistic concurrency `row_version`, `Idempotency-Key`)
- Frontend: React 19 + Vite + Tailwind CSS v4 (bilingual ZH/EN, light/dark semantic tokens, responsive desktop tables & mobile cards)
