---
id: foodcost-faq-unit-rounding-recovery-en
locale: en
feature: troubleshooting-and-recovery
related_tools:
  - validateFoodRecipe
  - previewFoodCostVariance
  - getFoodPeriodSnapshots
last_verified: 2026-12-29
---

# FAQ: Unit Conversions, Negative Variances, Rounding Residuals, and Post-Close Adjustments

## Applicable Roles
- All Food Cost users and operational support staff.

## Frequently Asked Questions
1. **Why can't liters (`L`) convert directly to kilograms (`kg`)?**
   Ingredient densities vary widely (e.g. cooking oil is ~920 g/L). Same-dimension SI conversions (`g/kg/mg`, `ml/L`) work universally, while cross-dimension conversions require an explicit ingredient-specific density rule.
2. **Why is my unexplained variance negative, and why wasn't it zeroed out?**
   Negative variance (`actual - theory - known < 0`) signals over-counted closing stock, unrecorded receipts, or under-portioning. It is always preserved and flagged `needs_investigation` so it cannot be hidden.
3. **Why does the sum of rounded recipe line costs differ by 1 cent from the total?**
   Intermediate arithmetic uses exact rationals; total cost is rounded to minor units at the end, and the difference is disclosed transparently in `rounding_residual_minor`.
4. **How do I record a late receipt or correction after a period is closed?**
   Closed periods are immutable and cannot be reopened. Record a linked post-close adjustment in an open current period; original frozen snapshots remain unchanged.
5. **Does this module deduct warehouse inventory?**
   **No.** All receipts, flows, and counts are managerial analysis copies and never mutate warehouse inventory ledgers.

## Query Example
- Call `getFoodPeriodSnapshots` to inspect frozen `cost_snapshots` and linked `adjustments` for a closed period.

## Failure & Recovery
- Concurrent period closes are serialized with SQLite transactions and optimistic `row_version` checks, ensuring at most one formal snapshot set; losing concurrent calls receive `409 CONCURRENT_CLOSE_CONFLICT`.

## Forbidden Actions & Redacted Examples
- Never tamper with closed period snapshots directly; never clamp negative variances to zero.
- Redacted example: Reference internal evidence IDs (e.g. `EV-202703-01`) without credentials or secrets.
