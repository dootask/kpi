---
id: bookings-menu.map
title: 预约排期中心入口与页面结构
type: menu-map
feature: bookings
scope: end-user
locale: zh
aliases:
  - 预约排期在哪里打开
  - bookings 有哪些页面
related_tools: []
related_pages: [application]
prerequisites: []
last_verified: "0.1.0"
---

# 预约排期中心入口与页面结构

- **应用入口**：工作台应用中心 -> 「预约排期」（`/apps/bookings/`）
- **一级 Tab 结构**：
  - `预约日程`：KPI 概览卡片、即将到来/已完成/已取消/全部状态切换、详情抽屉（改期/完成/取消/接待备注/一键创建跟进任务）与双表 Excel（`.xlsx`）导出。
  - `预约类型`：管理对外预约入口、团队轮询配置、复制链接与二维码/iframe 嵌入代码生成器。
  - `可用时段`：设置个人每周工作日可约时间区间、时区（默认 `Asia/Shanghai`）与例外不可用日期。
- **免登录公开页面**：
  - 访客预约页：`/apps/bookings/b/<slug>`（支持 `?embed=1&hideHeader=1&theme=light|dark&lang=zh|en`）
  - 访客凭证管理页：`/apps/bookings/manage/<token>`（支持改期、取消与 `.ics` 日历下载）
