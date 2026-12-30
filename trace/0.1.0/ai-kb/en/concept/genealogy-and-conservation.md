# Core Concepts: Genealogy, Conservation & Rework Cycles

## 1. Product Scope & Boundaries
Batch Traceability manages bidirectional lot and serial genealogy from incoming supplier lots through subcontract processing, split/merge, multi-input assembly, rework, packaging serial binding, and customer shipment — plus reproducible snapshots and recall drills. It stores authorized contract references without directly mutating external inventory, shopfloor, or returns ledgers.

## 2. Immutable Ledger & Quantity Conservation
Every lot enforces exact quantity conservation at its configured unit precision:

`opening + received + produced + returned = consumed + shipped + scrapped + closing`

- Consumptions, splits, and shipments cannot exceed available `closing` balance (HTTP 422).
- `quarantined` and `scrapped` lots cannot be consumed, split, or shipped.
- All ledger events are append-only in `lot_events` and never overwritten.

## 3. Rework Cycles & Bounded Traversal
Non-rework cycles are rejected on write (HTTP 422). Explicit rework edges (`is_rework = true`) are allowed and flagged with `cycle_detected` during BFS/DFS traversal. Traversal maintains a visited set and enforces `max_depth` (default 10, max 20) to guarantee bounded termination without infinite loops.

## 4. Incomplete Data & Source Conflict Alerts
Lots missing upstream vouchers, serials missing binding (`missing_review`), or conflicting source payloads are highlighted with warning indicators (`incomplete` / `conflict`). Conflicting records enter the source conflict queue without silently overwriting the ledger.
