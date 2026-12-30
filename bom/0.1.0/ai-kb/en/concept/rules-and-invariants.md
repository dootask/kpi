# Core Rules, Invariants & AI Safety Boundaries

## 1. Phantom vs. Optional Components
- **Phantom (`phantom`)**: Logical assembly grouping (such as `PH-FASTENER-KIT`) that is never stocked on its own; during explosion it passes demand transparently to its child components and is excluded from material rollups.
- **Optional (`optional`)**: Controlled by mutually exclusive `feature_group` and `feature_option` pairs (for example, choosing either `CARBON-15` or `FOLD-15` within `PROP-KIT`). At most one default option may be enabled per mutex group.

## 2. Exact Fractions, UOM Conversions & Scrap Formula
- Quantities and UOM conversion factors are stored and calculated as exact `Int64` rational fractions (`num / den`) so multi-level batch explosions never accumulate floating-point drift.
- Calculation order: `net = parent_qty × (qty_num / qty_den) × uom_factor` → resolve tiered or base scrap rate in basis points (`200 bps = 2.00%`) → `scrap = net × (bps / 10000) + fixed_scrap` → `gross = net + scrap`.
- Original exact fractions and rounding modes (`exact`, `ceil`, `round_half_up`) are preserved permanently.

## 3. Revision Lifecycle & Effectivity Uniqueness
- Lifecycle: `draft → reviewing → approved → effective → superseded`.
- Only one `effective` revision may cover any date for a given `(product, factory)`. Activation validates optimistic `version` and date overlap inside an atomic transaction so concurrent activations allow strictly one winner.
- Effective and superseded revisions are immutable read-only snapshots; changes must be introduced by copying to a new draft revision.

## 4. Remediating Circular References
- The validator tracks recursion paths across intra-BOM hierarchy lines and child sub-BOMs to detect cycles (e.g. `A → B → A`).
- Submission is rejected with HTTP 422 and line-located diagnostics until the offending component reference is removed or replaced.

## 5. AI Safety Boundaries
- AI assistants are restricted to **read-only queries, validation, explosion calculations, where-used tracing, and draft creation**.
- **AI must never directly sign off approvals, activate effectivity, perform bulk mutations, or modify/delete effective revisions.** High-impact actions require human review in the UI.
