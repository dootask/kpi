---
id: shortlinks-navigation.menu-map
title: 短链活码页面与功能导航
type: menu-map
feature: shortlinks
scope: end-user
locale: zh
aliases:
  - 短链活码有哪些页面
  - 批量导入和存活检测在哪里
  - 扫码统计和爬虫过滤在哪里看
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 shortlinks 插件
negative: []
last_verified: "0.1.0"
---

# 页面与功能导航

- **短链与活码**：主工作台，顶部包含自动显隐的「风险预警条」（死链/临期/高额度/活码余卡预警）与 4 项 KPI 卡片，支持关键词/模式/状态/分组/风险筛选、CSV 批量导入抽屉、单条与全量「检测存活」、复选框多选批量打包下载二维码 ZIP、新建/编辑抽屉（含设备分流、A/B 权重、活码上限配置）、详情与历史抽屉以及二维码美化与宣传海报/嵌入分享弹窗。
- **扫码统计**：全局及单链数据分析工作台，包含「排除爬虫流量」开关、A/B 变体占比对比、访问趋势图、24 小时时段热力分布、设备/操作系统/浏览器/来源/UTM 参数分布及 CSV 导出。
- **UTM 生成器**：可视化拼装 `utm_source`、`utm_medium`、`utm_campaign`、`utm_term`、`utm_content` 参数，支持常用渠道模板与一键生成短链。
- **公开访问与活码落地页（`/apps/shortlinks/r/:code` 与 `/apps/shortlinks/p/:code`）**：对外免登录智能分流跳转与活码展示页，支持口令解锁、活码满额兜底提示及 `?embed=1` 透明嵌入。
