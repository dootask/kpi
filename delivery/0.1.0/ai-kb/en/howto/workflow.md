---
id: delivery-howto-workflow-en
locale: en
feature: delivery-dispatch-pod
related_tools:
  - draftRoute
  - listMyStops
  - getPodStatus
  - listUnclearedReturns
last_verified: "2026-12-29"
---

# How-To Guide: Dispatch, Driver Execution & Clearance

## 1. Dispatch & CSV Import
1. Open **Dispatch** and click **New Route** (or draft via `draftRoute`).
2. Click **Import CSV**, download the UTF-8 BOM sample template (`customer_name,contact_name,contact_phone,address,zone,time_window,order_no,sku,item_name,unit,unit_price,dispatched_qty`), preview validation results, and commit valid rows.
3. Reorder stops with up/down controls and print the A4 loading manifest.

## 2. Driver Single-Stop Execution & Weak-Network Queue
1. In **Today**, open **Driver Stop View** on an assigned stop.
2. Scan SKU/order barcodes to confirm loading, tap **Mark Arrived**, and verify accepted/rejected/shortage/redelivery counts using the large touch steppers until conservation balances.
3. Capture photos and handwritten signature (proxy signs require explicit relation and reason), review the secondary confirmation summary, and submit.
4. Under poor connectivity, the submission is queued locally with a unique `device_event_id` and displayed in the bottom `"Pending Sync N"` bar for safe idempotent retry.

## 3. Return Handoffs, Loss Adjudication & Closing Routes
1. Open **Exceptions** (`listUnclearedReturns`) to clear pending returns via **Return Scan** and pending shortages via **Resolve Loss**.
2. Export returned handoffs using **Export Returns CSV** (formula-injection protected UTF-8 BOM) for downstream returns processing.
3. Once all stops and exceptions are cleared, close the route in **Today** or **Dispatch**.
