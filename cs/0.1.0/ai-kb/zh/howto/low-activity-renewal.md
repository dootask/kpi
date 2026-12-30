---
id: cs-howto-low-activity-renewal
locale: zh
feature: signals-and-renewals
related_tools:
  - listCsSignals
  - listCsRenewals
  - getCsPortfolioMetrics
last_verified: 2026-12-29
---

# 低活跃风险挽回与续约周期管理

## 适用角色
- CSM（跟进、认领信号、启动挽回计划、记录续约跟进）、主管与复核人（续约结果双人/正式来源确认）。

## 风险信号与挽回流程
1. **查看活动信号**：调用 `listCsSignals` 按状态（`open` / `acknowledged`）查看低活跃、数据缺失或续约阻碍信号。
2. **Episode 去重规则**：同一服务实例连续多期触发同一低活跃规则时，只维持一条活动信号（同一 `episode_no`），避免告警轰炸；认领（`acknowledged`）仅记录责任人与下一步，不代表风险已消除。
3. **恢复与重开**：指标恢复达标后信号自动或经核验关闭为 `resolved`；若后续再次恶化，则开启新的 `episode_no`。
4. **人工挽回计划**：由 CSM 人工确认启动挽回计划，明确风险原因、责任人、下次联系日期与升级路径。

## 续约周期与结果确认
1. **阶段推进**：`upcoming` → `engaging` → `pending_confirmation` → `renewed` / `churned` / `deferred`。
2. **到期不自动流失**：即便已过服务到期日（如 2027-06-30），若未收到确认，状态保持 `pending_confirmation`。
3. **确认门禁**：
   - `renewed` 必须关联正式续签合同来源或完成独立双人手工确认，且确认后只生成一个新续约周期。
   - `deferred` 必须填写明确复访日期（`revisit_on`），不允许无限期悬空。

## 禁止行为与脱敏反例
- 禁止 AI 自动向客户发送群发邮件/消息、出具报价或调用 `confirmRenewalOutcome` 变更续约结论。
- 脱敏反例：续约统计按币种分别汇总（如 CNY 与 USD 分列），不得跨币种直接相加。
