---
id: webhook-hub.overview.concept
title: 集成与自动化中心是什么
type: concept
feature: webhook-hub
scope: end-user
locale: zh
aliases:
  - webhook-hub 是干什么的
  - 集成与自动化中心功能介绍
  - 怎么把 GitHub 或 Sentry 通知接到 DooTask 群里
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 webhook-hub 插件
negative:
  - 暂不支持主动定时轮询外部系统 API，仅支持入站 Webhook 推送
last_verified: "0.1.0"
---

# 集成与自动化中心是什么

## 定义
集成与自动化中心（`webhook-hub`）是 DooTask 的入站 Webhook 与 DevOps 自动化插件，用于承接 GitHub、GitLab、Gitea、Sentry、Prometheus / Alertmanager 及任意通用 JSON Webhook 事件，通过可视化路由规则将告警与研发动态推送到 DooTask 成员或群组，并联动创建 DooTask 任务。

## 核心能力
- **6 套内置连接器模板**：GitHub（HMAC-SHA256）、GitLab（Token）、Gitea（HMAC-SHA256）、Sentry、Prometheus / Alertmanager、通用 JSON Webhook
- **可视化路由与动作编排**：按事件类型与字段路径条件匹配，支持「集成助手」机器人发送 Markdown 卡片（保存规则自动拉群）及自动创建 DooTask 任务
- **测试模拟与一键重放**：内置带签名的测试事件模拟器、完整投递审计日志、一键重放以及日志详情一键调用原生新建任务弹窗
- **异常告警与统计**：投递失败支持 5 分钟防抖私信告警管理员与菜单角标提醒，提供近 7 天投递趋势看板与 CSV 导出
