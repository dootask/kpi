# Mailroom

Enterprise mailroom and parcel delivery management app replacing ad-hoc chat groups and paper shipping ledgers. Built for multi-campus front desks, employees, site supervisors, and finance teams.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Mailroom Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Rapid Barcode Intake & Multi-Unit Splitting**: Continuous barcode/QR intake (hardware barcode scanner Enter + camera scanning), carrier & normalized waybill deduplication per site, multi-piece sub-parcels (`package_units`), shelf assignment & relocation, cold-chain / valuable / damaged flags, damage photo capture with retention cleanup, and unclaimed parcel queue.
- **Privacy-First Matching & Rotating Pickup Codes**: Duplicate-name verification shows only department and phone suffix. Personal pickup codes support instant rotation, one-time revocable proxy authorization, and automatic invalidation upon reassignment, batch void, or completion. Valuable parcels require in-person pickup and reject proxy grants; short-code brute-force triggers per-site cooldown.
- **Partial Handover, Return Receipts & Dispute Witnessing**: Verify by pickup code or employee confirmation, sign off partial units while keeping remaining units `partial_picked`, log carrier return receipts for overdue parcels, and track mispickup disputes with supervisor-witnessed physical return and full immutable custody history.
- **Outbound Shipping & Department Cost Allocation**: Submit shipping requests, receive at desk, hand off to carriers with waybill writeback, and allocate shipping costs by department/cost center with CSV export.
- **Smart Shift Inventory & Alerts**: Import shelf templates via CSV, run shift handovers and stock counts with automatic custody-event reconciliation (parcels legitimately picked during an active count are auto-reconciled rather than flagged missing), batch-print shelf labels & handover sheets, and send private arrival / 24h / 72h overdue reminders.

## Role Access Model

| Role | Scope | Permissions |
|---|---|---|
| **Administrator** | Global | Manage sites, shelves, retention policies, role bindings, and all operations |
| **Site Supervisor** | Assigned Site | Witness mispickup returns, resolve disputes, review inventory counts, return overdue parcels |
| **Front Desk Clerk** | Assigned Site | Intake, move shelves, verify pickup, process outbound shipments, run site counts (cross-site access blocked) |
| **Finance** | Global | View and export outbound shipping bills and department cost allocation |
| **Employee** | Personal | View own parcels, rotate pickup codes, create/revoke one-time proxy grants (non-valuable), submit outbound requests |
