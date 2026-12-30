---
id: planogram-concept-fixture-placement-visit
locale: en
feature: planogram-core-model
related_tools:
  - getPlanogramVersion
last_verified: 2026-12-29
---

# Planogram Versions, Fixtures, and Store Visit Boundaries

## Role Prerequisites
- Roles: HQ Merchandiser, Regional Supervisor, Store Manager, Store Executor, and Verifier.
- Scope: Every request is filtered server-side by workspace, domain, and authorized region IDs.

## Core Concepts
- **Fixture / Shelf / Slot Modeling**: Millimeter-level dimensions for fixtures, shelf usable widths and clear heights, and non-overlapping slot coordinates on each shelf.
- **Planogram Version**: Specifies which display item, orientation, facing count, target quantity, and required flag belong to each slot for a store type, governed by independent review and frozen publishing.
- **Boundary vs. Equipment Inspection**: Planogram verifies whether specific SKUs occupy designated shelf slots with required facings against a frozen plan version. Out-of-stock issues only record replenishment references and never mutate warehouse inventory.

## Query Example
Call `getPlanogramVersion` to inspect fixture geometry, slot placements, and dimension verification status.
- Input: `{"id": "pv-summer-v1"}`
- Expected: Version metadata, status (`active`), `dimension_verified` flag, shelves/placements array, and `allowed_actions`.

## Failure & Recovery
- If any placed item has unknown dimensions, `dimension_verified` is `false` and publishing is blocked until verified millimeter dimensions are saved.
- A `404` indicates missing or unauthorized objects; do not probe IDs across regions.

## Prohibited Actions & Redacted Example
- AI must never publish, withdraw, or sign off planogram reviews.
- Redacted example: Summaries must mask personal phone numbers and GPS coordinates (e.g., use `East China / Demo Store A`).
