---
id: foodcost-menu-map-chef-cost-owner-en
locale: en
feature: navigation-and-roles
related_tools:
  - getMe
  - listFoodRecipes
  - listFoodCostPeriods
  - getFoodCostMetrics
last_verified: 2026-12-29
---

# Role Navigation Map: Chef, Cost Accountant, Store Manager, and Reviewer

## Applicable Roles
- Restaurant Owners / Admins, Head Chefs, Cost Accountants, Store Managers, Independent Reviewers.

## Tabs & Responsibilities
1. **Recipes**:
   - Head Chef: Maintain ingredients, unit conversions, measured yields, recipe/subrecipe drafts, and submit for review.
   - Independent Reviewer: Inspect expanded cost breakdowns, approve/return drafts, and activate effective windows.
2. **Pricing**:
   - Owner / Cost Accountant: Review period weighted-average ingredient prices (with missing prices flagged `unknown`) and run What-If margin & substitution simulations.
3. **Sales**:
   - Cost Accountant / Store Manager: Preview & import POS sales CSVs (deduplicated by `source_key`), verify refund/cancel semantics, and configure dish code mappings.
4. **Variance**:
   - Store Manager / Head Chef: Record opening/closing stock counts and known uses (`waste`, `staff_meal`, `tasting`).
   - Cost Accountant / Reviewer: Audit actual-vs-theory-vs-known conservation variances and document investigation reviews.
5. **Closing**:
   - Cost Accountant: Verify close preconditions, submit periods to `reviewing`, and export formula-guarded CSV cost cards and variance reports.
   - Independent Reviewer: Close & freeze periods, create post-close adjustments in open periods, compare per-store metrics (never averaged across stores/currencies), and inspect audit events.

## Permission Check Example
- Call `getMe` to inspect `is_chef`, `is_cost_accountant`, `is_reviewer`, and `capabilities`.

## Failure & Recovery
- If an operation returns `403 Forbidden`, verify role assignment or ensure an independent reviewer (different from the submitter) performs the approval/close.

## Forbidden Actions & Redacted Examples
- Do not reference nonexistent screens or global search protocols; this app does **not** register workspace global `search:`.
- Redacted example: Demo personas (Fang Yuan, Wu Shan, Xu Tian) are fictional placeholders.
