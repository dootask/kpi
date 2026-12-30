---
id: foodcost-howto-first-recipe
locale: zh
feature: recipes-and-yields
related_tools:
  - listFoodIngredients
  - createFoodRecipeDraft
  - validateFoodRecipe
last_verified: 2026-12-29
---

# 快速上手：原料建档、净料率、半成品展开与防环校验

## 适用角色
- 厨师长、成本核算员（AI 代理仅可创建草稿 `createFoodRecipeDraft` 与执行校验 `validateFoodRecipe`，不可送审、批准或生效）。

## 操作步骤
1. 调用 `listFoodIngredients` 核对已有原料编码、基础单位（`g`/`ml`/`pcs`）及现行净料率。若配方需跨量纲使用（如菜籽油按 `L` 采购、按 `g` 配料），必须先由授权人配置原料专属密度换算。
2. 编写半成品（如 `SR-001 秘制照烧汁`，设定一次产出量 1000ml）或主菜草稿，调用 `createFoodRecipeDraft` 录入净料量与关联半成品版本。
3. 调用 `validateFoodRecipe` 执行结构与成本预检：检查 DFS 循环引用（阻断 `A -> B -> A`）、单位可换算性、净料率范围（`0 < y <= 100%`）及递归展开后的单份成本卡。
4. 校验无误后，由厨师长在界面点击「送审复核」，再由独立复核人批准并设定生效日期。

## 输入示例
- `validateFoodRecipe` 传入 `id: "rv_dc001_v1"`, `period_id: "period_2027_03_hz"`。
- 预期：返回 `valid: true`，展开鸡腿肉 160g/80%=200g（¥4.00）+ 香米配菜（¥2.00）= ¥6.00，标准食材成本率 30.00%。

## 失败与恢复
- 返回 `RECIPE_CYCLE_DETECTED`：移除形成环路的子配方引用行后重新校验。
- 返回 `MISSING_UNIT_CONVERSION`：为该原料补充对应密度/包装换算规则后重试。
- 返回 `INVALID_YIELD_RATE`：将净料率修正至 `(0%, 100%]` 区间。

## 禁止行为与脱敏反例
- 禁止 AI 直接执行菜谱送审、复核批准或生效；禁止强行将升与千克按 1:1 换算。
- 脱敏反例：示例配方编码使用 `DC-001`、`SR-001`，不导入生产机密配方底稿。
