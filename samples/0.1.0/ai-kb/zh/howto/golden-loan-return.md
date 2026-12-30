---
id: samples-howto-golden-loan-return
locale: zh
feature: golden-loan-return
related_tools:
  - listSampleUnits
  - listGoldenSamples
  - sealGoldenSample
  - requestGoldenSampleUnseal
  - reviewGoldenSampleUnseal
  - borrowSampleUnits
  - returnSampleUnits
  - requestSampleDisposition
  - reviewSampleDisposition
last_verified: "2027-03-25"
---

# 金样封存、双人解封审批与样品间借还隔离

## 角色前提
- 封金样、借还与处置申请由样品保管人或授权人员操作；金样解封审批（`reviewGoldenSampleUnseal`）与处置审批（`reviewSampleDisposition`）必须由**不同于申请人的独立审批人**执行（严禁自提自审）。

## 操作步骤
1. **封存金样**：仅当某技术版次拥有 `accepted`（无条件接受）确认记录且该版次对应实物处于 `available` + `good` 状态时，执行 `sealGoldenSample` 录入封样编号与保留期。封存后该实物受保护，严禁直接借出或寄出。
2. **金样双人解封**：确需解封借用或换版替换时，保管人先调 `requestGoldenSampleUnseal`，再由独立审批人调 `reviewGoldenSampleUnseal`。
3. **内部借样与逐件归还**：调 `borrowSampleUnits` 按唯一实物码原子锁定 `unit_claims`；归还时调 `returnSampleUnits` 逐件检验：
   - `good` -> 恢复 `available`；
   - `damaged` / `consumed` / `lost` -> 转入 `quarantine` 隔离架且不可再借出。
4. **独立处置审批**：对 `quarantine`、`at_customer` 或 `lost` 实物发起 `requestSampleDisposition`（报废/修复转可用/客户留样/遗失/遗失找回），由独立审批人执行 `reviewSampleDisposition` 生效。

## 输入示例
```json
{
  "items": [
    {
      "unit_id": "unit_sp021_b03",
      "condition_after": "damaged",
      "notes": "摄影搬运压损边角灰板，转隔离待报废审批"
    }
  ]
}
```

## 预期结果与失败恢复
- 破损件自动进入 `quarantine` 桶，后续再尝试借出返回 409 `UNIT_IN_QUARANTINE`；审批报废后进入 `scrapped` 终态，原实物码与历史事件永久可查。

## 禁止行为与脱敏反例
- **禁止**拿“有条件接受（`accepted_with_conditions`）”或历史版次确认去封金样。
- **禁止**直接修改状态字段绕过双人解封或处置审批。
