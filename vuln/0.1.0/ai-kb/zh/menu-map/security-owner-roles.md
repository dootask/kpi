---
id: vuln-menu-map-security-owner-roles
locale: zh
feature: navigation-and-rbac
related_tools:
  - getMe
  - listVulnSystems
  - listVulnInstances
  - getVulnMetrics
last_verified: "2026-12-29"
---

# 漏洞管理角色菜单映射与权限边界

## 角色前提
- 打开应用后系统调用 `getMe` 获取当前身份、有效角色（`security_admin` / `security_ops` / `system_owner` / `fixer` / `verifier` / `auditor` / `viewer`）及授权系统列表。

## 页面入口与职责分工
1. **导入中心**：安全运营上传/粘贴 CSV、JSON、SARIF 2.1.0 报告，执行脱敏预检、查看坏行隔离与扫描批次历史。
2. **漏洞实例**：全员按已授权系统范围查看漏洞台账，使用页面内过滤（`/` 聚焦）按系统、状态、优先级、逾期与复发筛选；点选行打开右侧详情抽屉执行分流、分派、修复、复测、延期、豁免或拆分。
3. **修复队列**：系统责任人与修复工程师管理多实例修复计划（草稿创建、激活、删除未激活草稿）及待修复/受阻队列。
4. **复测例外**：独立复测人核验 `pending_retest` 队列；安全审批人独立审核误报与限期风险接受并可撤销豁免。
5. **趋势设置**：查看 MTTR、原期限准时率、按系统分布与即将到期豁免；管理员维护系统登记、默认 SLA 天数策略并查看脱敏审计日志。

## 权限与隐私红线
- 列表计数、筛选结果、单条详情、附件下载、脱敏导出与 AI 工具调用均执行同一服务端系统范围过滤；越权访问统一返回中性 `404`。
- 本应用**不接入**宿主全局搜索协议，防止漏洞定位信息越权暴露。
