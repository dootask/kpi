# Item Rental

A full-lifecycle equipment, test-device, prototype, and kit rental workspace designed for internal loan pools and external recordkeeping rentals.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Item Rental Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Half-Open Scheduling & Buffers**: Prevents double-booking on serialized items, enforces pre/post cleaning & transfer buffers, computes peak concurrency via boundary sweep-line for quantity pools, and atomically locks all shared components across kits/bundles.
- **QR Handoff Desk & Accessory Tracking**: Supports barcode/QR lookup, condition grading, photo evidence, dual-party digital signature sealing, partial checkout/return, and strict unreturned-accessory retention (returning the main unit does not release missing accessories).
- **Overdue Risk Guard**: Overdue physical units automatically block checkout for the next booking and surface available replacement unit suggestions without auto-bumping reservations.
- **Deposit & Settlement Ledger**: Internal loans default to free; external rentals record hourly/daily/tiered fees and deposits (recordkeeping only, non-negative balance, second-person approval on deductions, deposits excluded from rental revenue).
- **Guest-Safe External Portal & Embed**: Time-limited, revocable guest links and transparent iframe embeds showing only external category availability and fee terms without exposing internal schedules.
