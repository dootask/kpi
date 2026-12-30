---
id: foodcost-howto-first-recipe-en
locale: en
feature: recipes-and-yields
related_tools:
  - listFoodIngredients
  - createFoodRecipeDraft
  - validateFoodRecipe
last_verified: 2026-12-29
---

# Quick Start: Ingredients, Net Yields, Subrecipe Expansion, and Cycle Prevention

## Applicable Roles
- Head Chefs, Cost Accountants (AI agents may only create drafts via `createFoodRecipeDraft` and validate via `validateFoodRecipe`; submission, approval, and activation require authorized human reviewers).

## Steps
1. Call `listFoodIngredients` to verify existing codes, base units (`g`/`ml`/`pcs`), and active net yields. Cross-dimension usage (e.g. `L` vs `kg`) requires an ingredient-specific density conversion configured by an authorized user.
2. Draft subrecipes (e.g. `SR-001`, specifying batch output quantity) or menu dishes using `createFoodRecipeDraft`.
3. Run `validateFoodRecipe` to check bounded DFS cycle detection (blocks `A -> B -> A`), unit convertibility, net-yield bounds (`0 < y <= 100%`), and expanded per-portion cost card.
4. Once validated, the head chef submits for independent review and the reviewer approves and activates with a non-overlapping effective date window.

## Input Example
- `validateFoodRecipe` with `id: "rv_dc001_v1"`, `period_id: "period_2027_03_hz"`.
- Expected: `valid: true`, chicken 160g / 80% = 200g (4.00 CNY) + sides (2.00 CNY) = 6.00 CNY standard food cost, 30.00% food cost rate.

## Failure & Recovery
- `RECIPE_CYCLE_DETECTED`: Remove cyclic subrecipe reference lines and re-validate.
- `MISSING_UNIT_CONVERSION`: Configure an ingredient-specific conversion/density rule first.
- `INVALID_YIELD_RATE`: Correct yield rate into `(0%, 100%]`.

## Forbidden Actions & Redacted Examples
- AI agents must not submit, approve, or activate recipes; never assume `1 L = 1 kg`.
- Redacted example: Use fictional demo codes `DC-001` and `SR-001`.
