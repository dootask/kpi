---
id: commission-menu-map-zh
locale: zh
feature: commission-navigation
related_tools:
  - getMe
  - getDashboard
  - getMyEarnings
  - listSettlementIssues
  - getAnalytics
last_verified: "2026-12-29"
---

# 销售提成页面导航地图

| 页签 | 核心职责 | 适用角色 | 关联操作 |
|---|---|---|---|
| 我的提成 | 查看本人当期净可结/预估/冲回 KPI、逐笔展开核算公式、确认对单、发起异议与打印个人单期 A4 明细 | 全体销售及成员 | `getMyEarnings`、`explainEarning` |
| 业绩明细 | 查看与筛选订单业绩、异常队列（缺人/缺成本）、录入订单、UTF-8 BOM CSV 导入、多人基点分摊与登记回款/退款 | 运营、薪酬、主管、管理员（销售仅见本人归属） | 录入/导入/分摊/回款退款 |
| 方案试算 | 管理提成方案与版本、查看 SVG 阶梯曲线、复制新版本并运行历史数据方案差异试算 | 薪酬、管理员（全员可阅公开规则） | `listPlans`、`simulatePlan` |
| 结算与异议 | 跟踪结算单状态机（待确认→已确认→主管已批→财务已锁→已导工资条→发放已核）、裁决异议、异议转协同任务与映射导出工资条 CSV | 主管、薪酬、财务、管理员（销售仅见本人） | `listSettlementIssues` |
| 分析 | 按产品品类与部门查看综合提成率、追踪待追回负数结转余额与关键操作审计日志 | 角色分域（管理看全局，销售看个人） | `getAnalytics` |
