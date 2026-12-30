---
id: foodcost-concept-theory-actual-waste-en
locale: en
feature: variance-conservation
related_tools:
  - getFoodCostMetrics
  - previewFoodCostVariance
last_verified: 2026-12-29
---

# Theory Gross, Net Yield, Actual Usage, Known Uses, and Unexplained Variance

## Applicable Roles
- Restaurant Owners, Head Chefs, Cost Accountants, Store Managers, Independent Reviewers.

## Core Definitions & Conservation Invariants
1. **Net vs. Gross Quantity**: Recipes specify net required quantities; theoretical gross usage equals `net_quantity / net_yield_rate` (`0 < y <= 100%`). For example, 160g net chicken at 80% yield requires 200g gross chicken.
2. **Actual Usage**: `actual = opening + receipts + transfer_in - purchase_return - transfer_out - closing`.
3. **Known Uses (`waste`, `staff_meal`, `tasting`, `promo_sample`)**: Attributions explaining part of actual usage. They are **never subtracted from actual usage a second time**.
4. **Unexplained Variance**: `unexplained = actual - theory - known_uses`. May be positive or negative; negative unexplained variances are preserved as-is and flagged `needs_investigation`, never clamped to zero.
5. **Managerial Costing Boundary**: This module provides managerial food cost analysis only. It **does not deduct warehouse inventory or generate statutory accounting entries**. Standard food cost rate excludes rent and labor and must never be presented as net profit margin.

## Query Example
- Input: Call `getFoodCostMetrics` with `site_id: "site_hz_shanhai"`.
- Expected: Returns separated per-store standard food cost rate, actual consumption rate, and actual/theory/known/unexplained cost figures (never averaged across stores or currencies).

## Failure & Recovery
- If closing stock or weighted average price is missing for an ingredient, cost fields return `unknown` (`null`) rather than zero; record the missing count or receipt cost and recalculate.

## Forbidden Actions & Redacted Examples
- Never auto-convert unexplained variance into waste; never present food cost rate as net profit.
- Redacted example: Use fictional demo stores (e.g., Shanhai Bistro Hangzhou); never expose real supplier contract prices or personal data.
