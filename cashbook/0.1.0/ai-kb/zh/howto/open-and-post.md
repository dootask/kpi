---
id: open-and-post-zh
locale: zh
feature: shifts-and-entries
related_tools:
  - previewCashShiftOpening
  - previewCashEntry
  - previewImport
last_verified: 2027-02-01
---

# 快速开始：钱箱开班、现金收付与 CSV 导入

## 角色前提
- 收银员或现金主管在工作台界面操作开班与现金流水过账。
- AI 助手仅可执行 `previewCashShiftOpening`、`previewCashEntry`、`previewImport` 等只读/试算校验，不可代为执行正式开班或过账。

## 操作步骤
1. **开班预检**：调用 `previewCashShiftOpening`（传入 `location_id`），核对前班交接实盘基数及未决差异/在途移交提醒。同钱箱仅允许一个活动班。
2. **确认期初开班**：当面点清前班移交实物后确认开班，系统自动关联前班 `prev_shift_id`，不允许手工篡改覆盖上期差额。
3. **现金收付预检与过账**：通过 `previewCashEntry` 校验币种、方向符号（收现 `receipt`/备用金补入 `float_in` 为正；退款 `refund`/现金支付 `cash_payout`/缴存 `safe_drop` 为负）及 `source_system + source_key` 去重，确认无误后由操作员在界面提交。
4. **POS CSV 导入**：使用 `previewImport` 预检 UTF-8 CSV，重复来源键会自动标为去重跳过，微信/支付宝等电子支付行会被逐行拦截。

## 输入示例
```json
{
  "shift_id": "shift_sz01_a_am",
  "kind": "receipt",
  "amount_minor": 250000,
  "currency": "CNY",
  "payment_method": "cash",
  "source_system": "pos",
  "source_key": "POS-20270201-001",
  "reason": "早班门店零售收现汇总"
}
```

## 失败恢复与禁止行为
- 遇到 `ACTIVE_SHIFT_EXISTS`（409）：须先完成当前活动班盲盘与双签关班，再开启下一班。
- 遇到 `NON_CASH_REJECTED`（422）：剔除电子支付行后重新预检。
- 禁止在未确认实物的情况下盲目开班，禁止通过修改来源键重复导入同一笔 POS 现金单。
