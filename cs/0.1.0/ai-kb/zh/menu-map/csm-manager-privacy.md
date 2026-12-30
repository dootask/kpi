---
id: cs-menu-csm-manager-privacy
locale: zh
feature: navigation-and-permissions
related_tools:
  - getMe
  - getDashboard
  - getCsPortfolioMetrics
last_verified: 2026-12-29
---

# 菜单导航与角色权限矩阵

## 适用角色
- CSM、交付复核人、客户成功主管、受限销售/只读账号。

## 主导航映射
| 导航页签 | 核心职责 | 关联能力 |
|---|---|---|
| 客户组合 | 客户档案、健康状态、服务期、交接/合并与 CSV 导入 | `listCsCustomers`、`getCsCustomer`、`createCsCustomerDraft` |
| 健康信号 | 低活跃/缺数/续约阻碍去重列表、认领与挽回计划 | `listCsSignals` |
| 成功计划 | 客户上线与采用计划、里程碑提交、独立复核与延期 | `listSuccessPlans`、`createSuccessPlanDraft` |
| 续约工作台 | 到期周期队列、意向阻碍跟进与结果确认 | `listCsRenewals`、`getCsPortfolioMetrics` |
| 评分设置 | 版本化评分卡权重/新鲜度/阈值配置、系统设置与审计日志 | `listHealthScorecards`、`getSettings` |

## 列级隐私与越权防护
- **联系人敏感字段（手机/邮箱）与合同参考金额**需显式授予敏感查看权限（或属于该客户责任 CSM 且策略允许）；未授权的销售账号、只读账号及 AI 仅看到脱敏占位（如 `***`），禁止借导出或详情接口绕过。
- 系统管理员配置插件参数并不自动继承敏感联系人明文读取权，除非在配置字段中显式授予。
- 所有写入审批、里程碑核验、评分发版、客户合并、续约结论确认均须由授权人工在界面复核执行，禁止 AI 越权调用。
