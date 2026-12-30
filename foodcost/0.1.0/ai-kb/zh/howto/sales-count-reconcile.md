---
id: foodcost-howto-sales-count-reconcile
locale: zh
feature: sales-and-reconciliation
related_tools:
  - previewFoodSalesImport
  - previewFoodCostVariance
last_verified: 2026-12-29
---

# POS 销售导入、退单语义、盘点归因与期间结账

## 适用角色
- 成本核算员、门店主管、独立复核人（AI 仅可调用 `previewFoodSalesImport` 和 `previewFoodCostVariance` 预检，正式导入与结账须由授权人通过界面完成）。

## 操作步骤
1. **销售预检**：调用 `previewFoodSalesImport` 传入门店 `site_id` 和 POS CSV/行数组，逐行核对来源键去重、菜谱版本匹配和退单语义：
   - `refund_after_prep`（已出餐退款）：`prepared_quantity > 0`，**仍计入理论耗用**；
   - `cancel_before_prep`（未制作取消）：`prepared_quantity = 0`，**不计入耗用**；
   - `complimentary`（赠餐）：按实际出餐计耗用；
   - 未知菜码：标记为 `blocked`，**不视作零销售**且阻断期间完整结账。
2. **解阻映射**：由成本员在界面「销售映射」配置外部菜码映射后，系统自动解阻匹配的历史阻断销售行。
3. **盘点与已知用途**：录入期初/期末盘点与报损/员工餐后，调用 `previewFoodCostVariance` 核对实耗、理论、已知用途与未解释差异。
4. **独立结账**：成本员提交待复核（`reviewing`），独立复核人（非提交人）核验无阻断项后结账冻结快照。

## 输入示例
- `previewFoodCostVariance` 传入 `id: "period_2027_03_hz"`。
- 预期：返回鸡腿肉实耗 22kg（¥440）、理论 20kg（¥400）、已知用途 1.5kg（¥30）、未解释差异 0.5kg（¥10），`can_full_close: true`。

## 失败与恢复
- 结账提示 `CLOSE_PRECONDITION_FAILED`：先处理所有 `blocked` 销售行、补齐期末盘点与缺失单价，或由复核人经审批显式选择「带例外披露结账」。

## 禁止行为与脱敏反例
- 禁止忽略 `blocked` 销售行强行标为完整结账；禁止重复导入同一 `source_key` 造成销量翻倍。
- 脱敏反例：POS 订单号采用虚构前缀 `POS-HZ-202703-001`，不记录真实顾客手机号或支付流水号。
