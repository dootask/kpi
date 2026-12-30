---
id: returns-howto-workflow-en
locale: en
feature: returns-workflow
related_tools:
  - checkEligibility
  - draftRma
  - previewRefund
  - getRmaTimeline
last_verified: "2026-12-29"
---

# Returns & RMA Standard Operating Procedure

## 1. Eligibility Check & RMA Creation
1. Call `checkEligibility` or click **New RMA** in the RMAs tab to select the source order. The system matches active policies by delivery date, channel, and SKU, and displays live eligible quantities.
2. If an item hits overdue, non-returnable, gift, or bundle rules, Support/Admin must explicitly enable **Policy Exception Override** with an audited rationale.
3. Customers can also submit requests via a revocable **Order Invite Link** or by verifying **Order # + Independent Verification Code** in the self-service portal.

## 2. Multi-Parcel Receiving & Blind-Count Inspection
1. Open the **Warehouse** tab and toggle **Big-Scan Mode** for high-contrast expected-vs-scanned variance tracking.
2. Scan or enter a tracking/parcel number to receive packages. Unknown arrivals without an RMA can be recorded as **Unauthorized Arrival Staging** tickets and matched later.
3. Open **Inspect** to blind-count actual, passed, missing, wrong-item, and damaged quantities along with quarantine bins. Choosing **Reject & Return** requires mandatory proof notes or evidence photos.
4. Any discrepancy automatically places the line in `disputed` status for QC adjudication.

## 3. Refund Receipt Recording & Exchange Out-of-Stock Conversion
1. Open the **Settlement** tab or click **Refund / Exchange** from the RMA detail drawer.
2. **Partial Parcel Gate**: When 1 of 2 expected parcels arrives, full RMA refund is blocked (`409 PARCEL_INCOMPLETE`); Finance can issue a partial refund strictly bounded by inspected & passed units.
3. **Unique Receipt Deduplication**: After refunding externally, enter the unique receipt number; duplicate submissions return `409 DUPLICATE_REFUND_RECEIPT`.
4. **OOS Exchange to Refund**: If a replacement SKU is out of stock before shipment, convert the line to refund-only. The server cancels pending replacement shipments and locks the line to prevent double compensation.
