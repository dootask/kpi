# Severity Grading, Containment Boundaries, and Closure Rules

## Severity Levels (S1–S4)
- **S1 (Critical / Line Stop)**: Safety, recall risk, or line stoppage. 2-hour containment SLA, automatic containment task creation, admin escalation.
- **S2 (Major)**: Functional failure or lot nonconformance (e.g., `Q-2026-0017` incoming M3 screw low torque). 8-hour containment SLA, automatic containment task, 15-day CAPA window.
- **S3 (Moderate)**: Process deviation or internal audit nonconformity. 24-hour response, 30-day closure.
- **S4 (Minor)**: Packaging, labeling, or cosmetic observation. 48-hour response, 45-day closure.

> **Governance Rule**: Escalating severity upward is allowed; **downgrading severity requires an independent downgrade reason and review by a quality reviewer distinct from the reporter**.

## Containment Quantity Conservation
- Every containment must specify a concrete `scope_object` (lot, WIP station, or warehouse hold).
- Conservation invariant: `released_qty + scrapped_qty + remaining_qty = quarantined_qty`, with `remaining_qty >= 0`.
- Example: In `Q-2026-0017`, releasing 470 of 480 quarantined pieces leaves exactly 10 isolated; any attempt to over-release is rejected with HTTP 422.
- Urgent complaints support the **Contain-First** fast track so shipment holds apply immediately while evidence is collected.

## Lifecycle & Independent Closure
States: `new -> triaged -> contained -> investigating -> actioning -> verifying -> closed` (plus `rejected` and `reopened`).
- Closure requires all active CAPA actions completed, latest effectiveness verification passed, explicit `close_reason`, and **closer distinct from the original reporter**.
- Closed cases are immutable; recurrences must be recorded via a Reopen event to preserve the audit chain.
