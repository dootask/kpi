---
id: rental-howto-workflow-en
locale: en
feature: rental-workflow
related_tools:
  - searchAvailability
  - previewRentalPrice
  - getMyRentals
  - listAtRiskBookings
  - getBookingDetail
last_verified: "2026-12-29"
---

# Standard Rental Workflow (Booking, Handoff, Extension & Deposits)

## 1. Search Availability & Create Booking
1. Open **Availability** and select your start/end window. The server computes real-time slot counts including turnaround buffers.
2. Click **Book Now**, choose Internal Free or External Paid, review the live quote (frozen as a snapshot at submission), and submit. If full, join the waitlist or create a 30-minute auto-expiring hold.

## 2. Extension Preview & Replacement Swap
- Open any booking detail drawer, pick a new return time, and click **Preview Conflict** before applying.
- When an overdue checkout blocks an upcoming reservation, use **Handoff Desk → Swap Replacement** to reassign an available unit from the same pool without auto-bumping other bookings.

## 3. QR Checkout & Return Inspection
1. Look up the physical unit by serial or QR code, verify mandatory accessories, grade condition (A/B/C), attach photos, and capture dual signatures (sealed with SHA-256 hash).
2. If the main body is returned while accessories are missing, the booking stays `partially_returned` and the unit remains `pending_inspect` (cannot pass inspection) until accessories are returned or resolved via a damage case.
3. Cross-depot returns enter `in_transit` until received and inspected at the home depot.

## 4. Deposit Ledger & Settlement
- Record external deposit collections, partial refunds, and approved deductions (recordkeeping only).
- Any deduction enters `pending_approval` and requires a different finance reviewer/admin to approve. Bookings can close once deposit balance reaches zero.

## 5. CSV Bulk Import & Export
- Use **Pools → Import CSV** with Dry-Run Preview before committing. Export UTF-8 BOM formula-safe CSVs for bookings and deposit ledgers from **Deposits**.
