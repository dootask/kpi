---
id: returns-concept-overview-en
locale: en
feature: returns-core
related_tools:
  - getMe
  - getDashboard
  - checkEligibility
  - previewRefund
  - getRmaTimeline
last_verified: "2026-12-29"
---

# Returns & RMA Core Concepts & Financial Conservation

The Returns & RMA workspace manages physical reverse fulfillment end-to-end (eligibility review, return shipping, multi-parcel receiving, blind-count warehouse inspection, QC adjudication, manual refund receipt recording, and replacement dispatch). By default, refunds are recorded via **manual post-inspection receipts** and never trigger automatic payment gateway transfers.

## 1. Strict Server-Side Quota Conservation
Every order line enforces the following invariant inside a serializing database transaction:
`eligible_qty = fulfilled_qty - settled_qty - active_in_flight_qty`
- **Reproducible Example**: If a customer bought 3 units, 1 is already settled, and 1 is in an active in-flight RMA, only **1 unit** remains eligible. Requesting 2 units is rejected with `409 QUOTA_EXCEEDED`. Cancelling or rejecting an in-flight RMA immediately restores the reserved quota.

## 2. Integer-Cent Promotional Discount Allocation
All monetary calculations operate in integer cents:
- Order-level promotional discounts are allocated across lines via Largest Remainder.
- Partial returns on the same line use cumulative boundary differences `floor(net * (prev + qty) / fulfilled) - floor(net * prev / fulfilled)`.
- **Reproducible Example**: For 3 units totaling ¥100.00 (10,000 cents) net paid, three sequential 1-unit returns cap at **¥33.33, ¥33.33, and ¥33.34**, summing strictly to ¥100.00 without losing a cent or exceeding original net paid. Shipping refunds are capped independently.

## 3. Roles & Privacy Boundaries
- **Support**: Review/approve/reject RMAs, print return labels, update logistics, issue/revoke customer portal invite links.
- **Warehouse**: Scan-receive multi-parcel returns, run blind-count inspections, stage unauthorized arrivals.
- **QC**: Adjudicate missing/wrong/damaged discrepancies and enforce rejection proof.
- **Finance**: Verify net refund caps and record globally unique refund receipts.
- **Sanitized Anti-Example**: Neither AI tools nor the customer self-service portal may expose internal staff notes, organization department trees, or other customers' orders. Collaborative follow-up tasks include discrepancy SKU details only and strictly omit customer addresses or phone numbers.
