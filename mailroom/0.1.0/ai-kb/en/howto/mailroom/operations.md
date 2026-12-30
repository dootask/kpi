---
id: mailroom.howto.operations
title: Mailroom Operational Guide
type: howto
feature: mailroom
scope: end-user
locale: en
aliases:
  - how to batch scan parcels
  - how to do partial pickup
  - how to create proxy grant
  - how to run shift inventory count
related_tools: [listMyParcels, getShelfLoad, listOverdueParcels, draftDispatch]
related_pages: [application]
last_verified: "0.1.0"
---

# Mailroom Operational Guide

## 1. Continuous Barcode Intake & Multi-Unit Splitting
1. Open the **Intake** tab, pick the site, carrier, shelf, and sub-unit count (e.g. `3` for a 3-box shipment).
2. Scan waybills using a hardware scanner (Enter to submit) or the camera scanner; failed entries keep the input intact for quick correction.
3. Duplicate-name matches show only **department and 4-digit phone tail**. Leave recipient blank to route ambiguous items to the **Unclaimed** queue.
4. Click **Void Batch** to revoke erroneous unpicked parcels and immediately invalidate their pickup codes.

## 2. Partial Handover of Multi-Unit Parcels
1. Open the parcel detail drawer or **Verify Pickup** drawer.
2. Select the specific units being handed over (e.g. 2 of 3) and enter the pickup/proxy code.
3. The parcel transitions to `partial_picked` while the remaining unit stays `stored`.

## 3. One-Time Proxy Grant & Sanitized Voucher
1. In **My Parcels**, open a non-valuable parcel and authorize a colleague.
2. Share the one-time voucher link/QR (displays only site name, masked parcel ID, and short code).
3. Click **Revoke** anytime to invalidate the proxy code immediately.

## 4. Shift Inventory Count & Auto-Reconciliation
1. Start a shift count snapshot under **Inventory**.
2. Scan units on shelves; parcels legitimately picked up during the count are automatically marked `auto_reconciled` from custody events instead of falsely flagged `missing`.
