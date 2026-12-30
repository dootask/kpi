---
id: shopfloor-concept-overview-en
locale: en
feature: shopfloor-core
related_tools:
  - getMe
  - getDashboard
  - getLotTrace
  - getWorkInProgress
  - getShiftYield
last_verified: "2026-12-29"
---

# Shop Floor Core Concepts, Conservation & Yield Formulas

Shop Floor replaces paper process travelers for planners, team leads, operators, and QA inspectors. It covers serial process routing, lot splitting, rework sub-lot lineage, red-ink reversals, and read-only display boards. It intentionally excludes APS/MRP scheduling, machine PLC control, payroll, and general ledger accounting.

## 1. Strict Per-Operation Quantity Conservation
Every operation enforces transactional balance on the server:
- **Conservation Equation**: `received_qty + rework_in_qty = wip_qty + good_retained_qty + good_transferred_qty + hold_qty + scrap_qty + rework_out_qty`
- **No Step Skipping**: Serial routes transfer strictly between adjacent steps (`OP10 → OP20 → OP30`) with atomic deduction and downstream scan-receive.

## 2. Terminal Net Output & Rolled First-Pass Yield (FPY)
- **Terminal-Only Output**: Work order output counts ONLY terminal operation net good units—NEVER summing output across serial steps.
- **Rolled FPY**: Product of per-step `first_pass_good / first_pass_inspected`. Rework completions contribute to terminal net good output but NEVER inflate FPY. Zero denominators display as `—`.
- **Reproducible Example**: A 100-unit lot passes 90, holds 8, and scraps 2 at `OP10` (`FPY = 90 / 100 = 90.0%`). QA sends the 8 held units to a rework sub-lot returning to `OP10`; rework yields 7 good and 1 scrap through to the terminal step. Final outcome: Terminal Net Good = **97** max, Total Scrap = **3**, Rolled FPY = **90.0%**.

## 3. Role Boundaries & AI Scope
- **Planners**: Routes, CSV imports, work order release (freezes route version), completion CSV export.
- **Team Leads**: Lot splitting, operator dispatch, red-ink reversals, order closure, display board grants.
- **QA Inspectors**: Hold disposition (`release`, `scrap`, `rework` sub-lot).
- **Operators**: Barcode scan/claim, glove-friendly reporting, material issue, pause/handoff, per-operator offline queue sync.
- **AI Scope**: Read-only trace (`getLotTrace`), WIP inspection (`getWorkInProgress`), shift yield (`getShiftYield`), and dry-run simulation (`previewReport`). Actual mutations require human confirmation in the UI.
