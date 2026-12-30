---
id: feeds-entry.menu-map
title: 资讯雷达页面入口与导航地图
type: menu-map
feature: feeds
scope: end-user
locale: zh
aliases:
  - 资讯雷达在哪里打开
  - 资讯雷达有哪些页签和抽屉
related_tools: [getDashboard, listUnread, getSourceHealth, previewRule, draftDigest]
related_pages: [application]
last_verified: "0.1.0"
---

# 资讯雷达导航地图

- **主入口**：应用中心 -> 资讯雷达（`/apps/feeds/`）
- **一级标签页**：
  1. **阅读（Reader）**：桌面端「源树 / 条目列表 / 净化正文」三栏阅读器，移动端支持逐级钻取返回并保留位置；内置跨源出处切换、修订差异提示、个人星标与私密注记、按日期批量已读及非输入态阅读快捷键（`J/K/M/S//`）。
  2. **团队研判（Team Triage）**：共享待研判/已认领/已跟进/已忽略队列，支持选人认领、转工作任务、公开精选审批与 CSV 导出。
  3. **订阅源（Sources）**：频道管理与复制（自动排除私有源）、订阅源健康监控（正常/退避标黄/暂停标红）、单源试读与复测恢复、批量启停与删除、OPML 导入导出以及公开精选二维码与嵌入代码管理。
  4. **规则与简报（Rules & Digests）**：关键词/短语/排除词规则配置与历史试跑、每日/每周简报草稿编辑与打印分发、频道命中率/转任务率/失败率与积压排行榜，以及保留期数据清理。
- **对外独立/嵌入页**：
  - 公开精选只读页：`/apps/feeds/public/{token}`（支持 `?embed=1&hideHeader=1&theme=light|dark&lang=zh|en`）
