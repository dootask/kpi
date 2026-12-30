---
id: access-review-menu-map-zh
locale: zh
feature: manager-it-auditor-navigation
related_tools:
  - getMe
  - getDashboard
  - listReviewSystems
  - listMyReviewItems
  - listRevocationTasks
  - getPermissionReviewMetrics
last_verified: 2026-12-29
---

# 角色菜单导航与列权限说明

## 角色前提
- 首次进入可调用 `getMe` 与 `getDashboard` 识别当前账号所属业务域与角色（活动负责人、部门经理、资源负责人、IT 执行员、独立复验人、审计观察员）。

## 五大工作台视图
1. **复核活动**：活动负责人查看进度、双率统计、预检路由冲突、启动冻结快照、生成 IT 回收清单、关闭或中止活动（`listReviewSystems`、`getPermissionReviewMetrics`）。
2. **待我复核**：部门经理与资源负责人按员工/系统分组核验权限，高敏逐项确认、自审回避提示、冲突队列裁定（`listMyReviewItems`）。
3. **待回收与核验**：IT 执行员（领办工单 + 回报已撤路径）与独立复验人（对照完整新快照核验）严格分列操作按钮，绝不共用误导性「已完成」按钮（`listRevocationTasks`）。
4. **账号与漂移**：受控系统台账、权限快照导入预检、离职/无主/临期异常清单及权限漂移补充复核入口。
5. **报告设置**：双分母合规指标、脱敏导出、追加写审计日志、版本化模板与域角色绑定管理。

## 快速演示入口
- 演示组织「远航贸易」预置 `ERP-DEMO` 快照 `Q1-BASE` 与活动 `AR-2027-Q1`，可直接体验顾峰双路径回收核验、周明自审替补卢燕与白岚限期例外。

## 禁止行为与脱敏反例
- **禁止**：审计观察员提交复核决定或执行撤权；禁止 AI 下载全员原始明细。
- **反例**：审计观察员（沈宁）查看快照与导出时，账号标识自动脱敏展示，且仅限授权业务域。
