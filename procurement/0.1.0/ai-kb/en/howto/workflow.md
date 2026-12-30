# End-to-End Procurement Workflow

## 1. Quick PR Creation from Catalog & Tiered Approval
1. Open the **Requests** tab and click **New Request**.
2. Click **Pick from Catalog** in the line items section to search and insert standard SKUs with pre-filled specs, units, agreement prices, and preferred suppliers.
3. Submit the request: the system automatically matches the applicable amount tier (configurable via **Approval Rules**) and generates multi-level approval steps.
4. Approvers open the request drawer, review the **Multi-Level Approval Progress** stepper, enter comments, and approve step-by-step until the PR enters **Comparing**.

## 2. Multi-Supplier Quote Comparison & PO Generation
1. Click **Add Quote** in the request detail drawer to log bids from multiple suppliers.
2. Review automatically highlighted **Lowest** item/total badges and historical price deltas, click **Select Winner**, then **Generate PO** to auto-create the purchase order and linked accounts payable record.

## 3. GRN / QC, RMA Offset, and Invoice Three-Way Matching
1. In **Purchase Orders**, log deliveries and QC pass/defect counts with uploaded evidence.
2. For defective deliveries, click **Create RMA** (`Return & Refund`, `Quality Deduction`, or `Replacement`) or **Escalate to Task**. Confirming a refund/deduction RMA automatically offsets the linked AP net balance idempotently.
3. In either the PO or AP detail drawer, click **Add Invoice** to register VAT invoices (with global duplicate invoice-number blocking) and monitor the live **Three-Way Match Bar (Ordered vs Received vs Invoiced)**.
