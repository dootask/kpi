---
id: cs-howto-handoff-success-plan
locale: zh
feature: success-plans
related_tools:
  - createCsCustomerDraft
  - createSuccessPlanDraft
  - previewImport
last_verified: 2026-12-29
---

# 成交交接、CSV 导入与成功计划里程碑

## 适用角色
- CSM（起草客户、导入预检、创建计划与提交里程碑）、交付复核人（独立审核里程碑）、主管（审批客户激活与转交）。

## 操作步骤
1. **客户建档或 CSV 导入**：
   - 单条建档调用 `createCsCustomerDraft`，必填客户名称、`source` 与 `external_key`（保证同源幂等不重档），附带服务实例起止日期与来源合同引用。
   - 批量建档先调用 `previewImport`（`kind: "customers"`）核对逐行校验错误，确认无误后由授权人经界面提交。
2. **制定成功计划与里程碑**：
   - 调用 `createSuccessPlanDraft` 为客户设定目标与阶段里程碑（如“30 人启用项目协作”“完成首次月度价值复盘”），明确基线、目标、截止日及双方负责人。
   - 经负责人确认后激活计划。
3. **提交证据与独立复核**：
   - 里程碑提交必须填写可核查的成果证据（`evidence_ref`）与结果摘要，仅关联已完成任务但缺少成果证据将无法通过复核。
   - 提交人与复核人必须为不同成员，防止自提自审；里程碑延期后系统自动保留原截止日期（`original_due_on`）。

## 输入示例
- `createSuccessPlanDraft`：`{ "goal": "90 天内核心业务团队稳定上线", "template_version": "onboarding-v1", "milestones": [{ "key": "m_adopt", "title": "30 人启用项目协作", "baseline": "0 人", "target": "30 人", "due_on": "2027-02-15" }] }`

## 预期与失败恢复
- 预期：生成草稿计划与里程碑列表；若复核时发现证据不足，复核人可选择退回 `working` 状态并补充说明。

## 禁止行为与脱敏反例
- 禁止用无证据的普通任务勾选冒充客户价值里程碑达成。
- 禁止 AI 直接执行里程碑验证（`verifySuccessMilestone`）或覆盖原截止日期。
- 脱敏反例：导入示例仅使用虚构企业名“锦禾商贸”与占位合同号 `CTR-JH-2026-01`。
