---
id: queue-entry.menu-map
title: 排队叫号页面入口与导航地图
type: menu-map
feature: queue
scope: end-user
locale: zh
aliases:
  - 排队叫号在哪里打开
  - 排队叫号有哪些页面
related_tools: [getDashboard, getQueueLoad, getWindowStats, getDaySummary]
related_pages: [application]
last_verified: "0.1.0"
---

# 排队叫号导航地图

- **主入口**：应用中心 -> 排队叫号（`/apps/queue/`）
- **一级标签页**：
  1. **窗口台**：窗口人员实操工作台，含当前服务票据卡、下一位/重呼/到窗/完成/过号/转窗/暂停操作、前台代取、积压转任务与窗口聚焦快捷键。
  2. **候号队列**：按队列、状态与优先级筛选全站票据，支持优先调整、过号召回/重排、跨业务换队、58/80mm 小票打印与 CSV 导出。
  3. **网点与投屏**：管理网点营业规则、模板复制、业务队列与窗口配置、CSV 导入导出，以及签发/撤销取号与投屏二维码和网页嵌入代码。
  4. **报表**：展示中位/P90 等待时间、服务耗时、过号率、按业务与时段分布、CSV 班报导出、日终未清交接与操作审计记录。
- **对外独立/嵌入页**：
  - 取号页：`/apps/queue/kiosk/{token}`
  - 顾客手机候号页：`/apps/queue/ticket/{ticketToken}`
  - 大厅只读投屏：`/apps/queue/screen/{token}`
