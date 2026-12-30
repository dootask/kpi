---
id: samples-concept-request-version-unit
locale: en
feature: request-version-unit
related_tools:
  - listSampleRequests
  - getSampleRequest
  - listSampleUnits
last_verified: "2027-03-25"
---

# Core Model: Sample Requests, Immutable Spec Revisions & Unique Physical Units

## Role Prerequisites
- Roles: Sales/Merchandising, R&D Prototyping Engineer, Sample Room Custodian, Independent Approver.
- AI agents may only call sanitized read/draft tools (`listSampleRequests`, `getSampleRequest`, `listSampleUnits`) and cannot freeze specs, record customer confirmations, or alter physical custody.

## Key Concepts
1. **Sample Request**: Customer-oriented sampling ticket (e.g., `SP-2027-021 Folding Storage Box`) organizing multiple revisions and physical prototypes.
2. **Immutable Spec Revision**: Lifecycle `draft -> frozen -> superseded`. Once frozen, a SHA-256 content digest is locked and parameters cannot be edited in place; any change requires creating a new revision (Rev A -> Rev B -> Rev C).
3. **Unique Physical Unit**: Each accepted prototype receives a unique serialized unit code (e.g., `SP021-B-01/02/03`) rather than pooling 3 pieces into an anonymous count. Every unit occupies exactly one of 10 mutually exclusive custody states at any time.
4. **Boundary vs. General Equipment Rental**: Sample loans are tied to spec revisions, customer confirmations, and golden sealing—never replacing fixed assets, inventory stock, quotes, or mass production orders.

## Steps & Example
1. Call `listSampleRequests` with status or customer filters.
2. Call `getSampleRequest` with `id: "req_sp2027_021"` to inspect Rev A/B diffs, builds, confirmations, and units.
3. Call `listSampleUnits` with `unit_code: "SP021-B-01"` to verify exact custody state.

## Expected Output & Recovery
- Returns structured request/version/unit projections with SHA-256 digests; unknown or unauthorized IDs return neutral `404`.

## Prohibited Actions & Sanitized Anti-Example
- **Never** edit frozen spec parameters in place or apply a Rev A confirmation to Rev B units.
- **Anti-example**: Demo data uses fictional entities (`Northshore Demo Trading`, masked phone `138****4201`); never expose internal costs or real personal PII in public views.
