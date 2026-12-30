---
id: vuln-howto-prioritize-and-remediate
locale: zh
feature: triage-and-remediation
related_tools:
  - previewVulnTriage
  - createRemediationPlanDraft
  - listVulnSystems
last_verified: "2026-12-29"
---

# 优先级分流与补丁修复计划拟定

## 角色前提
- 安全运营与系统责任人可调用 `previewVulnTriage` 试算分级建议，并调用 `createRemediationPlanDraft` 生成多实例修复计划草稿；正式分级、分派与激活计划仅限授权人员在 UI 中确认。

## 操作步骤
1. 调用 `listVulnSystems` 核对目标系统的业务重要度与暴露面。
2. 对待分流实例调用 `previewVulnTriage`，查看综合 CVSS 分数、系统重要度、离线 KEV 标签与补丁可用性生成的建议优先级及缺失字段提示。
3. 安全人员在实例抽屉中点击「分级分流」确认业务优先级并填写理由，系统将冻结首次有效 SLA 期限。
4. 针对需要联合升级的多个实例，调用 `createRemediationPlanDraft` 起草补丁计划（填写目标日期、变更单号与回归说明），再由负责人在「修复队列」中激活计划。

## 输入与预期示例
- 输入：`createRemediationPlanDraft({ title: "OMS-01 序列化组件联合加固", instance_ids: ["inst-oms-dep-001"] })`
- 预期：生成 `draft` 状态的修复计划草稿，不改变实例关闭状态。

## 失败恢复
- 若实例被并发修改返回 `409 Conflict`，请刷新最新 `version` 后重试；若计划草稿尚未激活且无需执行，可通过「删除草稿」清理并保留审计记录。

## 禁止行为与脱敏反例
- **严禁** AI 生成漏洞利用验证代码或尝试直接修改生产配置；激活修复计划绝不能自动批量关闭关联漏洞实例。
- 关联工作台任务仅用于研发排期协作，任务完成不代表漏洞已修复。
