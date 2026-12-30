---
id: foodcost-howto-sales-count-reconcile-en
locale: en
feature: sales-and-reconciliation
related_tools:
  - previewFoodSalesImport
  - previewFoodCostVariance
last_verified: 2026-12-29
---

# POS Sales Imports, Refund Semantics, Stock Counts, and Period Closing

## Applicable Roles
- Cost Accountants, Store Managers, Independent Reviewers (AI agents may run `previewFoodSalesImport` and `previewFoodCostVariance` only; formal commits and period closing require authorized humans).

## Steps
1. **Preview POS Sales**: Call `previewFoodSalesImport` with `site_id` and CSV/rows to inspect source-key deduplication, active recipe resolution by business date, and order semantics:
   - `refund_after_prep`: `prepared_quantity > 0`, **still consumes ingredients**;
   - `cancel_before_prep`: `prepared_quantity = 0`, **consumes 0**;
   - `complimentary`: consumes ingredients based on prepared quantity;
   - Unknown dish code: marked `blocked`, **never treated as zero sales**, blocks full period close.
2. **Resolve Blocked Codes**: Configure POS dish mappings in the Sales tab to automatically unblock matching rows.
3. **Counts & Variance Preview**: Record opening/closing stock counts and known uses (`waste`, `staff_meal`), then call `previewFoodCostVariance`.
4. **Independent Close**: Cost accountant submits to `reviewing`; an independent reviewer verifies preconditions and closes the period, freezing cost snapshots.

## Input Example
- `previewFoodCostVariance` with `id: "period_2027_03_hz"`.
- Expected: Chicken actual 22 kg (440 CNY), theory 20 kg (400 CNY), known uses 1.5 kg (30 CNY), unexplained 0.5 kg (10 CNY), `can_full_close: true`.

## Failure & Recovery
- `CLOSE_PRECONDITION_FAILED`: Map all blocked POS rows, complete closing counts and missing prices, or explicitly perform a reviewer-approved close with exception disclosure.

## Forbidden Actions & Redacted Examples
- Never ignore blocked sales rows during full close; never allow duplicate `source_key` rows to double-count consumption.
- Redacted example: Use synthetic POS keys like `POS-HZ-202703-001`; never store customer phone numbers or payment tokens.
