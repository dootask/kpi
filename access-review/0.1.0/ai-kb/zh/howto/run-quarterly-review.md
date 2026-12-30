---
id: access-review-howto-quarterly-review-zh
locale: zh
feature: run-quarterly-review
related_tools:
  - previewReviewCampaign
  - listMyReviewItems
last_verified: 2026-12-29
---

# 发起季度双阶段权限复核与回避路由

## 角色前提
- 复核活动负责人创建草稿并调用 `previewReviewCampaign` 核查路由冲突；经理与资源负责人通过 `listMyReviewItems` 查看本人待办并在界面逐项提交决定。

## 操作步骤
1. 选择受控系统（如 `ERP-DEMO`）与已冻结基准快照（`Q1-BASE`），创建复核活动草稿并开启双阶段复核。
2. 调用 `previewReviewCampaign` 检查两类阻断清单：
   - **自审冲突**：如部门经理周明持有本人大额审批权限，必须指定替补复核人（如卢燕），未指定替补前不可决定、绝不自动保留。
   - **无主服务账号**：如 `svc-report-demo` 缺少责任人，自动落入待认领异常队列。
3. 授权人启动活动冻结分母后，低敏项可批量复核；高敏项禁止批量保留，须逐项填写业务理由。
4. 若经理第一阶段与资源负责人第二阶段结论矛盾，系统自动送入冲突队列，由独立负责人裁定后方可生成回收清单。

## 输入示例与预期
- **输入**：调用 `previewReviewCampaign` 检查 `cmp-2027-q2-draft`。
- **预期**：清晰列出 `selfReviewConflicts`（周明）与 `missingOwnerItems`（`svc-report-demo`），不自动默认保留。

## 失败恢复
- 遇 `422 SELF_REVIEW_SUBSTITUTE_REQUIRED` 时，先由活动负责人指派非本人替补；遇 `422 HIGH_RISK_BATCH_RETAIN_FORBIDDEN` 时，改用逐项复核抽屉人工确认。

## 禁止行为与脱敏反例
- **禁止**：经理自审本人权限或本人实际控制的服务账号；禁止 AI 代为提交复核决定或批量保留高敏权限。
- **反例**：周明尝试直接提交 `ri-q1-zhouming` 保留决定，服务端严格返回 `403`。
