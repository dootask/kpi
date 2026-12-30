---
id: access-review-howto-import-snapshot-zh
locale: zh
feature: import-permission-snapshot
related_tools:
  - previewPermissionSnapshot
  - previewImport
last_verified: 2026-12-29
---

# 导入多主体权限快照与异常预检

## 角色前提
- 系统负责人、复核活动负责人、IT 执行员或复验人可执行预检（`previewPermissionSnapshot` / `previewImport`）；正式冻结快照（`commitPermissionSnapshot`）仅限授权人工通过界面确认提交。

## 操作步骤
1. 按 UTF-8 BOM 模板准备 CSV，包含 `source_key`、`external_account_id`、`principal_type`（`employee`/`external`/`service_account`/`orphan`）、`employment_status`、`resource_key`、`permission_key`、`risk_level` 与 `grant_path`（多路径组继承须拆行保留全部路径）。
2. 如实声明快照覆盖范围：`isComplete: true` 代表完整系统导出；部分部门导出必须标 `isComplete: false` 并填写 `coveredDepartments`。
3. 调用 `previewPermissionSnapshot` 查看坏行、离职员工（如顾峰）、无主服务账号（如 `svc-report-demo`）、临期外部顾问（如白岚）及多继承路径清单。
4. 零坏行确认后，由授权人通过界面提交冻结快照。

## 输入示例与预期
- **输入**：提交 `ERP-DEMO` 的 `Q1-BASE` 预检请求，含顾峰两条路径 `group:采购组` 与 `group:历史导出组`。
- **预期**：返回 `terminatedCount: 1`、`orphanCount: 1`、`expiringCount: 1`、`autoDeletedCount: 0` 与 `multiPathGrants` 明细。

## 失败恢复
- 若返回 `422 CREDENTIAL_FIELD_FORBIDDEN`，请立即从导出的 CSV/JSON 中删除 `password`/`secret`/`token` 等凭据列后重新预检；若存在重复 `source_key`，修复坏行再提交。

## 禁止行为与脱敏反例
- **禁止**：导入真实或测试密码、私钥与访问令牌；禁止对缺失字段的账号直接自动删除或推定已撤权。
- **反例**：CSV 表头误含 `password_hash` 列时，预检阶段直接阻断并拒绝落库。
