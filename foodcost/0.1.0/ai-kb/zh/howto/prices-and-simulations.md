---
id: foodcost-howto-prices-and-simulations
locale: zh
feature: pricing-and-simulation
related_tools:
  - simulateFoodCost
  - listFoodRecipes
last_verified: 2026-12-29
---

# 期间加权均价、含税口径、缺价标记与毛利敏感性试算

## 适用角色
- 餐饮老板、成本核算员、厨师长、AI 试算助手（仅只读试算，不落正式账）。

## 加权均价规则与操作步骤
1. **加权均价公式**：`(期初成本 + 有效收货成本 + 调入成本 − 采购退回成本) / (期初数量 + 有效收货数量 + 调入数量 − 采购退回数量)`。
2. **调出排除**：调出按当期均价计价，**不进入加权分母**，避免扭曲单价。
3. **缺价语义**：分母为 0 或期初/收货缺价时标记为 `unknown`，展开成本卡中 `cost_known: false`、`unit_cost_minor: null`，绝不按 0 元免费计算。
4. **敏感性试算**：调用 `simulateFoodCost`，传入 `recipe_version_id`、`menu_price_minor`（假设售价）、`price_overrides`（涨价假设）、`yield_overrides`（出成率变化）或 `substitutions`（替代原料），实时对比基准与试算差异。

## 输入示例
- `simulateFoodCost`：`{ "recipe_version_id": "rv_dc001_v1", "menu_price_minor": 2200, "price_overrides": [{ "ingredient_id": "ing_chicken", "unit_price_minor": 2400, "unit": "kg" }] }`。
- 预期：`simulation_only: true`，鸡肉单份由 ¥4.00 升至 ¥4.80，总食材成本 ¥6.80，标准食材成本率 30.91%，不修改数据库正式记录。

## 失败与恢复
- 若试算返回 `MISSING_UNIT_CONVERSION`，请改用该原料基础单位或已配置换算单位重新试算。

## 禁止行为与脱敏反例
- **严禁 AI 在原料缺价时编造虚构单价填入正式收货或盘点账本**；试算结果不得冒充含租金人工的净利润。
- 脱敏反例：仅演示虚构价格（如鸡腿肉 ¥20.00/kg），不暴露真实供应链协议价。
