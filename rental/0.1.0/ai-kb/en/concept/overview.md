---
id: rental-concept-overview-en
locale: en
feature: rental-core
related_tools:
  - getMe
  - getDashboard
  - searchAvailability
  - previewRentalPrice
  - getMyRentals
  - listAtRiskBookings
  - getBookingDetail
last_verified: "2026-12-29"
---

# Item Rental Core Concepts, Buffers & Single Asset Entry

Item Rental manages future reservation timelines, shared kit/bundle turnover, QR handoff inspections, and external recordkeeping rentals for test devices, camera gear, prototypes, and tools. Asset ownership and depreciation belong to the asset hub; pooled physical units enforce a **single exclusive rental entry point** so no second asset ledger is created.

## 1. Half-Open Intervals & Turnaround Buffers
- Every reservation occupies `[start - buffer_before, end + buffer_after)` using half-open `[s, e)` overlap math (`s1 < e2 && s2 < e1`).
- **Reproducible Example**: With a 30-minute post-return buffer, if Booking A ends at `12:00`, the unit is reserved until `12:30`. Booking B requesting `12:29` is rejected with `earliestAvailable = 12:30`; requesting `12:30` succeeds immediately.

## 2. Atomic Bundle Locking & Quantity Peak Sweep-Line
- **Bundles**: All mandatory component pools and pinned serial units are locked inside a single `BEGIN IMMEDIATE` transaction. Two kits sharing one unique `24-70mm` lens cannot overlap.
- **Quantity Pools**: Peak concurrent occupancy is computed by boundary sweep-line (departures `-qty` processed before arrivals `+qty` at identical timestamps).

## 3. Single Exclusive Asset Entry
- Physical units bind their `assetHubRef` with `exclusivePoolLock`. Duplicate enrollment of the same asset reference is rejected with `ASSET_HUB_DUPLICATE`; conflicts halt lending until reconciled.

## 4. Role & AI Boundaries
- **Borrower**: Checks availability, books or waitlists, previews extensions, and views own rentals.
- **Custodian**: Manages scoped depot pools/units, executes QR checkout/return, inspects returned units, and sets maintenance blocks.
- **Dispatcher**: Approves bookings, swaps replacement units, resolves conflicts, and manages revocable guest links.
- **Finance**: Manages deposit entries and second-person approval of deductions (self-review of own financial adjustments is forbidden).
- **AI Scope**: Read-only availability, dry-run price preview, personal rentals, and at-risk diagnostics only. Final confirmations, handoffs, refunds, deductions, and cancellations happen in the UI.
