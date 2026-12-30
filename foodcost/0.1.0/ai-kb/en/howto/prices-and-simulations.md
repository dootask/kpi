---
id: foodcost-howto-prices-and-simulations-en
locale: en
feature: pricing-and-simulation
related_tools:
  - simulateFoodCost
  - listFoodRecipes
last_verified: 2026-12-29
---

# Weighted Average Pricing, Tax Basis, Missing Prices, and What-If Simulations

## Applicable Roles
- Restaurant Owners, Cost Accountants, Head Chefs, AI Simulation Assistants (read-only simulation without ledger writes).

## Rules & Steps
1. **Weighted Average Formula**: `(opening_cost + receipt_cost + transfer_in_cost - purchase_return_cost) / (opening_qty + receipt_qty + transfer_in_qty - purchase_return_qty)`.
2. **Transfer-Out Exclusion**: `transfer_out` is valued at the period weighted average and never enters the weighted-average denominator.
3. **Missing Price Transparency**: If denominator <= 0 or price is missing, cost is marked `unknown` (`cost_known: false`, `unit_cost_minor: null`), never `0`.
4. **What-If Simulation**: Call `simulateFoodCost` with `recipe_version_id`, hypothetical `menu_price_minor`, `price_overrides`, `yield_overrides`, or `substitutions` to compare baseline vs. simulated food cost, packaging cost, and standard food cost rate.

## Input Example
- `simulateFoodCost`: `{ "recipe_version_id": "rv_dc001_v1", "menu_price_minor": 2200, "price_overrides": [{ "ingredient_id": "ing_chicken", "unit_price_minor": 2400, "unit": "kg" }] }`.
- Expected: `simulation_only: true`, chicken line increases from 4.00 to 4.80 CNY, total food cost 6.80 CNY, standard food cost rate 30.91%, formal records untouched.

## Failure & Recovery
- If `MISSING_UNIT_CONVERSION` is returned, use the ingredient's base unit or a configured conversion unit.

## Forbidden Actions & Redacted Examples
- **AI agents must never fabricate fictional ingredient prices to fill missing ledger costs.** Simulation results do not represent net profit.
- Redacted example: Demo prices such as 20.00 CNY/kg are fictional placeholders.
