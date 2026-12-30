# Subcontract Collaboration Quickstart

This guide walks planners, receiving clerks, quality engineers, and vendor contacts through the end-to-end subcontracting workflow.

## 1. Create & Invite a Subcontract Order (Planner)
1. Click **New** in the **Orders** tab and select a qualified vendor, process type, controlled drawing code & revision, quality gate, packaging spec, and promised date.
2. Add subcontract part lines with ordered quantities and keep mandatory drawing watermarking enabled.
3. Open the order drawer, click **Send Invite**, and optionally generate a time-limited restricted link in the **Links** sub-tab.

## 2. Vendor Confirmation & Revision Freeze
1. The vendor contact opens the authorized order or portal link, reviews the drawing revision and due date, enters process commitments, and clicks **Confirm Order**.
2. Confirmation freezes the order snapshot. Any later drawing revision must go through a formal **Change Request**, locking new shipments until the vendor re-confirms.

## 3. Carton Shipping & Receiving
1. Vendors dispatch boxes with unique box numbers, lot numbers, production dates, and tracking numbers.
2. Receiving clerks click **Book Receipt** on dispatched cartons (supporting barcode scan or manual box entry) and record OK, NG, and shortage counts.
3. Quantity conservation (`ok + ng + short = shipped`) is enforced automatically. Shortages, overages, mixed lots, and damaged packaging open structured exceptions without modifying original shipped quantities.

## 4. Quality Disposition & Order Closure
1. Quality engineers record rework, reship, concession, or return dispositions with rectification due dates.
2. Once all in-transit cartons are booked and no drawing re-confirmation is pending, planners close the order so it enters the closed-order supplier scorecard denominator.
