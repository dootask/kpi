# Frequently Asked Questions

### Q1: How do amount-tiered multi-level approval rules work?
Three tiers are pre-configured by default: `≤ ¥10,000` (Dept Manager), `¥10,000–¥50,000` (Dept Manager → Finance Review), and `> ¥50,000` (Dept Manager → Finance Review → Executive Final). Administrators can customize thresholds, step roles, and designated approvers via the **Approval Rules** button on the Requests tab.

### Q2: Does confirming an RMA automatically deduct Accounts Payable, and is it protected against double deduction?
Yes. Confirming a `Return & Refund` or `Quality Deduction` RMA posts a unique red-letter offset record to the linked payable (`Original PO − RMA Offset = Net Payable`) and recalculates the unpaid balance. Database uniqueness constraints and idempotency flags guarantee that re-confirming or completing an RMA never deducts twice. Confirmed RMAs also apply a quality penalty to the supplier's QC rating.

### Q3: How does duplicate invoice prevention and three-way matching work?
Every registered purchase invoice is checked against a globally unique invoice number constraint, rejecting duplicate submissions across all orders. The Three-Way Match Bar continuously compares Ordered Amount, Received Amount, and Invoiced Amount against Net Payable to highlight pending invoice balances.

### Q4: How can requesters reuse agreement prices when creating a PR?
Maintain standard items and agreement prices in the **Catalog** tab. Inside the **New/Edit Request** drawer, click **Pick from Catalog** to search active items and populate specs, units, agreement prices, and preferred suppliers in one click.

### Q5: How are Cumulative Bid Savings calculated?
For multi-bid requests, the system compares the highest quoted total against the selected winning (or lowest) bid total and aggregates total savings amount and savings rate % across compared requests.
