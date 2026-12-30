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
  - 告警去重和静默窗口怎么用
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 webhook-hub 插件
negative:
  - 暂不支持主动定时轮询外部系统 API，仅支持入站 Webhook 推送与出站 Webhook 转发
last_verified: "0.4.0"
---

# 集成与自动化中心是什么

## 定义
集成与自动化中心（`webhook-hub`）是 DooTask 的入站 Webhook 与 DevOps 自动化插件，用于承接 GitHub、GitLab、Gitea、Sentry、Prometheus / Alertmanager 及任意通用 JSON Webhook 事件，通过可视化路由规则实现告警防风暴去重、静默维护窗口、DooTask 机器人推送、自动创建任务以及出站 HTTP Webhook 转发。

## 核心能力
- **10 套内置连接器模板**：GitHub（HMAC-SHA256）、GitLab（Token）、Gitea（HMAC-SHA256）、Sentry、Prometheus / Alertmanager、Jenkins、阿里云效 / Coding DevOps、阿里云监控告警（支持 JSON 与 form-urlencoded）、腾讯云可观测/云监控告警、通用 JSON Webhook
- **消息模板实时卡片预览**：规则编辑页支持快捷变量芯片插入、DooTask 聊天卡片实时预览与出站 JSON Body 实时预览，前后端共用同一纯函数渲染器确保所见即所得
- **可视化路由与三类动作编排**：按事件类型与字段路径条件匹配，支持自由组合：
  - 动作 A：「集成助手」机器人发送 Markdown 卡片（保存规则自动拉群）
  - 动作 B：自动创建 DooTask 任务
  - 动作 C：出站 HTTP Webhook 转发（自定义 Header/JSON 模板、SSRF 防护、超时与 5xx/429 指数退避重试）
- **告警防风暴与静默维护窗口**：支持按指纹模板同窗口聚合去重（并在下一周期附带抑制摘要），支持跨午夜/日间静默维护时段及 `critical`/`error` 紧急告警穿透
- **测试模拟与一键重放**：内置带签名的测试事件模拟器、完整投递审计日志（含聚合去重与静默抑制状态）、一键重放（绕过静默/去重）以及日志详情一键调用原生新建任务弹窗
