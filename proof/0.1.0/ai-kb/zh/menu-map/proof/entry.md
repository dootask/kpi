---
id: proof-entry.menu-map
title: 协同审稿页面入口与导航地图
type: menu-map
feature: proof
scope: end-user
locale: zh
aliases:
  - 协同审稿在哪里打开
  - 审稿工作台有哪些菜单
related_tools: [getDashboard, listReviewRounds]
related_pages: [application]
last_verified: "0.1.0"
---

# 协同审稿导航地图

- **主入口**：应用中心 -> 协同审稿（`/apps/proof/`）
- **一级标签页**：
  1. **待我审**：展示当前等待本人裁决的审稿轮次卡片。
  2. **素材项目**：按项目、文件夹、格式与状态筛选素材，支持新建项目、批量上传、批量归档与 ZIP 原件+评论包导出。
  3. **审稿轮次**：查看所有内审/外审轮次的必审进度、阻断项数量与状态。
  4. **统计**：展示待审数、活跃项目、未决批注、已锁版数、平均审阅耗时与存储空间配额管理。
- **沉浸式审稿台**：点击任意素材或轮次进入，左侧版本轨与裁决区、中央画布/对版区、右侧批注与回复区均可折叠。
- **外审独立/嵌入页**：`/apps/proof/share/{token}`（支持 `?embed=1&hideHeader=1&theme=light|dark&lang=zh|en`）。
