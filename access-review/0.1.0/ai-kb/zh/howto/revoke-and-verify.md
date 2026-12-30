---
id: access-review-howto-revoke-verify-zh
locale: zh
feature: revoke-and-verify
related_tools:
  - listRevocationTasks
  - getPermissionSnapshot
last_verified: 2026-12-29
---

# 多继承路径回收执行与独立复验

## 角色前提
- IT 执行员查看 `listRevocationTasks` 领办回收任务并回报已移除路径；独立复验人（不能与 IT 执行员同人）对照最新完整快照核验。

## 操作步骤
1. 活动负责人为已最终裁定为撤销/降权的项目生成受控 IT 执行清单（未裁定冲突项绝不进入清单）。
2. IT 执行员（如姚森）领办任务、登记外部工单号（如 `ITSM-2027-0188`），在目标系统逐一移除全部授权路径后回报 `reported_done`。
3. 独立复验人（如叶乔）通过 `getPermissionSnapshot` 确认新快照完整覆盖目标系统，再在界面提交复验。
4. 若某路径（如 `group:历史导出组`）仍存在于新快照中，复验返回 `failed`，退回 IT 继续清理后再次复验。

## 输入示例与预期
- **输入**：查看 `listRevocationTasks` 筛选 `campaign_id=cmp-2027-q1`。
- **预期**：展示顾峰高敏导出权限的 `requiredPaths: ["group:采购组","group:历史导出组"]` 与 `removedPaths` 差异。

## 失败恢复
- 若误选部分部门导出快照导致复验返回 `unknown`，请重新导入声明 `isComplete: true` 的全量快照再次核验；若返回 `403`，请换由独立复验人操作。

## 禁止行为与脱敏反例
- **禁止**：IT 执行员自验本人撤权结果；禁止将部分快照中缺席记录当作已撤权证明；禁止 AI 自动触发撤权或代替人工点击复验通过。
- **反例**：仅移除「采购组」未移除「历史导出组」时，独立核验严格判 `failed` 且不计入回收完成率。
