---
id: delivery-menu-map-zh
locale: zh
feature: delivery-navigation
related_tools:
  - getMe
  - getDashboard
  - listMyStops
  - getPodStatus
  - listUnclearedReturns
  - draftRoute
last_verified: "2026-12-29"
---

# 配送签收界面导航与功能地图

工作台顶部包含 5 个核心功能标签页及 2 个专用页面：

| 入口 / Tab | 适用角色 | 主要能力 |
|---|---|---|
| **今日线路** (`?tab=today`) | 司机 / 调度 / 管理员 | 今日 KPI 总览、待送与进行中线路卡片、装车清单打印、核清关单、点击停靠点进入「司机大触控单站子页」 |
| **调度** (`?tab=dispatch`) | 调度 / 管理员 | 新建与复用线路模板、UTF-8 BOM CSV 批量导入订单、临时加单分件、手工调整站序、整线/单站改派司机（留痕并可选转工作台任务） |
| **异常返仓** (`?tab=exceptions`) | 文员复核 / 调度 / 管理员 | 拒收待返仓扫码销账、少货/破损责任裁决、沿用剩余量安排重投、异常转协同任务、导出防公式注入退回 CSV |
| **回单** (`?tab=pods`) | 全部授权角色 | 单站回单归档检索、查看 SHA-256 原件摘要与手写签名、A4 / 80mm 热敏单站隔离打印、客户争议追加更正、双 Tab 客户二维码与网页嵌入弹窗 |
| **分析** (`?tab=analytics`) | 文员复核 / 调度 / 管理员 | 按司机与线路统计首投全清率、未回单量、拒收量、改派留痕记录与审计日志 |
| **司机单站子页** | 承运司机 | 大触控装车核货、到站打卡、逐件守恒步进器、代收留痕、拍照、手写签名板、二次确认、底栏固定「待同步 N」 |
| **客户公开签收页** (`/p/:token`) | 外部收货客户 | 免登查看本站配送进度，核验验证码后独立确认实收/拒收并手写签收，支持 `?embed=1&hideHeader=1&theme=light|dark&lang=zh|en` |
