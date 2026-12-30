# How-To: Lot Split/Merge, Genealogy Trace & Recall Drills

## 1. Splitting Lots & Merge Preview
- **Split**: Open a lot detail drawer and run **Split Lot** with child lot number, quantity, and reason. Splitting 20 kg from a parent lot with 20 kg closing balance updates the parent to `closing = 0` (`consumed`) and creates the child lot with `opening = closing = 20 kg` linked by a parent-child edge.
- **Merge Preview**: Call `POST /api/lots/merge-preview` to validate UOM consistency and balances across candidate inputs before executing a merge transformation.

## 2. Bidirectional Genealogy & Point-in-Time Snapshots
- Open the **Genealogy Trace** tab, enter a lot or serial number (e.g., `LOT-AL-260401-08` or `SN-DR-000101`), and toggle between **Downstream Impact** (WIP, finished goods, customer shipments) and **Upstream Origin** (subcontract batches and raw material suppliers).
- Set an `as_of` UTC cutoff and click **Freeze Snapshot** to persist an immutable JSON graph and SHA-256 digest that reproduces identical figures even after newer shipments occur.

## 3. Recall Sandbox & Approval Gate
1. Create a sandbox recall draft on the **Recall Drills** tab with the suspect lot and reason.
2. Run **Assess Impact** to calculate affected lots, WIP, finished goods, shipped units (e.g., 60 customer units), full evidence chain, and customer notification draft.
3. Formal recall approval and lot quarantine must be reviewed and confirmed in the UI by a Quality Lead or Administrator.
