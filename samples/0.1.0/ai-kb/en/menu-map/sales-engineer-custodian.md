---
id: samples-menu-map-roles
locale: en
feature: role-navigation
related_tools:
  - getMe
  - listSampleRequests
  - listSampleUnits
  - listSampleShipments
  - listGoldenSamples
  - getSampleMetrics
last_verified: "2027-03-25"
---

# Menu Map & Role Access Matrix

## Role Prerequisites & Data Scoping
- Inspect `getMe` first to determine active `capabilities` (`manage_requests`, `approve_specs`, `manage_builds`, `manage_custody`, `approve_governance`, `view_customer_address`).
- Internal costs (`internal_cost_minor`) and full customer shipping addresses are permission-scoped and automatically redacted for AI agents and unauthorized roles.

## Five Workbench Views
1. **Requests**: Manage sampling tickets; open the right drawer to compare immutable spec revisions (Rev A/B/C), freeze specs, launch build rounds, record receipt inspections, enter manual customer confirmations, or issue/revoke one-time public confirmation links.
2. **Units**: Scan or type a unit code (e.g., `SP021-B-01`) to check its spec version and custody state, then ship, borrow, or request disposition directly.
3. **Shipments**: Track reserved, dispatched, delivered, and physically received shipments separately from technical confirmations.
4. **Custody (Golden & Loans)**: Manage golden sample seals, dual-approval unseal requests, internal loans with per-unit returns (routing damaged units to quarantine), independent disposition approvals, and golden manifest exports.
5. **Room (Dashboard)**: Monitor 10 mutually exclusive custody conservation buckets, cabinet/shelf occupancy, run inventory counts, and export formula-safe UTF-8 BOM CSV ledgers.

## External Customer Projection
- Accessible only via an explicitly issued one-time link; supports `?embed=1&hideHeader=1&theme=light|dark&lang=zh|en` presentation-only parameters with zero internal cost leakage.

## Prohibited Actions
- This application explicitly does **not** implement workspace global `search:` protocol; use in-app filters or unit code lookup instead.
