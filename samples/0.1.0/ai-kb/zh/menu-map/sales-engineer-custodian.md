---
id: samples-menu-map-roles
locale: zh
feature: role-navigation
related_tools:
  - getMe
  - listSampleRequests
  - listSampleUnits
  - listSampleShipments
  - listGoldenSamples
  - getSampleMetrics
last_verified: "2027-03-25"
---

# 菜单导航与角色权限矩阵（业务 / 研发 / 保管 / 审批 / 客户投影）

## 角色前提与权限边界
- 先调用 `getMe` 确认当前账号的 `capabilities`（如 `manage_requests`、`approve_specs`、`manage_builds`、`manage_custody`、`approve_governance`、`view_customer_address`）。
- 内部成本（`internal_cost_minor`）、完整客户地址与其他客户清单实行严格分权；AI 调用默认屏蔽内部成本与完整收件地址，且禁止触发 H 级变更接口。

## 工作台五个主视图
1. **打样需求（Requests）**：管理客户打样工单，点开抽屉查看不可变技术版次（Rev A/B/C）、冻结版次、下达制样、收样验收、代录客户确认与签发/撤销一次性客户确认外链。
2. **版次与实物（Units）**：支持扫码或手输实物码（如 `SP021-B-01`）秒级定位版本与状态，直接发起寄样、借样或处置申请。
3. **寄样确认（Shipments）**：展示寄样单、脱敏/授权地址、发运单号、承运物流节点与独立客户实物签收按钮。
4. **封样与借还（Custody）**：集中管理金样封存台账与双人解封审批、内部借还及破损归还入隔离、隔离/留客/报废独立审批队列，支持导出产前封样引用清单。
5. **样品间看板（Room）**：展示 10 桶互斥实物守恒看板、A/B/Q 柜位容量占用、发起柜位盘点与导出 UTF-8 BOM 实物履历 CSV。

## 外部客户投影页
- 仅在业务员为指定冻结版次显式签发一次性外链后可访问，支持 `?embed=1&hideHeader=1&theme=light|dark&lang=zh|en` 纯呈现参数，不展示任何内部成本或样品间库存。

## 禁止行为
- 本应用明确不接入工作台全局搜索 `search:` 协议，请使用应用内筛选或实物码定位。
