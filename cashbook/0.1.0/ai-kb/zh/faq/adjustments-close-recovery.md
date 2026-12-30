---
id: adjustments-close-recovery-zh
locale: zh
feature: variance-and-recovery
related_tools:
  - listCashDifferences
  - listCashAdjustments
  - listCashReversals
  - listAuditEvents
last_verified: 2027-02-01
---

# 常见问题：长短款调整、已关班补正、错账反向与故障恢复

## 1. 盘点少 10 元怎么办？可以直接改券别数量吗？
不可以。已封存的盘点券别永久不可修改。正确流程：
1. 保留真实实盘金额与 `-10.00` 短款差异单；
2. 保管人填写原因并提交盘亏调整申请；
3. 独立复核人（非申请人本人）审批通过后，系统原子写入一条 `-10.00` 盘亏调整流水，账面余额与实盘基数对齐，再执行双签关班。
4. 可调用 `listCashDifferences` 与 `listCashAdjustments` 查看差异与审批状态。

## 2. 已关班后才发现一笔晚到的 50 元现金怎么办？
严禁重开或篡改已关班的流水与日报快照。须在同钱箱**当前活动班**提交“已关班补正”，并关联引用原已关班 `original_shift_id`。原班次历史日报金额水位保持不变，当前班次余额与审计日志清晰记录来源。

## 3. 现金流水录错了金额怎么纠正？
已过账流水不可直接编辑或删除。请对原流水提交反向冲正申请（累计反向金额不可超过原单金额，否则返回 422 `REVERSAL_EXCEEDS_ORIGINAL`），由独立复核人审批后原子生成反向流水。可通过 `listCashReversals` 跟踪审批进度。

## 4. 服务异常重启后如何校验余额一致性？
所有写操作均在 SQLite WAL 事务内原子提交并记录至 `listAuditEvents`。重启恢复后，主管可通过“余额核验”从期初基数与全部有效流水重算余额并比对缓存表，确保分毫不差。

## 禁止行为
- 禁止 AI 助手代为提交过账、批准盘盈盘亏、执行反向冲正或关闭班次。
- 禁止任何角色自提自批调整申请或错账反向申请。
