---
id: webhook-hub.dedup-and-outbound.howto
title: 如何配置告警去重、静默维护窗口与出站 Webhook 转发
type: howto
feature: webhook-hub
scope: admin
locale: zh
aliases:
  - 怎么防止告警风暴刷屏
  - 怎么设置夜间静默免打扰时段
  - 怎么把事件转发到外部 HTTP Webhook
related_tools: []
related_pages: [application]
prerequisites:
  - 具备 webhook-hub 管理员权限
last_verified: "0.2.0"
---

# 如何配置告警去重、静默维护窗口与出站 Webhook 转发

## 1. 告警聚合去重（防风暴）
1. 在连接器「路由规则」中新建或编辑规则，展开「防风暴与静默窗口」。
2. 选择去重窗口（如 5 分钟 / 15 分钟或自定义秒数），并配置指纹模板（默认 `{{event}}:{{title}}`）。
3. 同一指纹在窗口内重复命中时将被记录为「聚合去重」并累加抑制次数；窗口过期后再次命中时自动放行，并在机器人卡片末尾附带上一周期去重摘要。

## 2. 静默维护窗口
1. 开启「静默维护时段」，设置起止时间（如 `23:00` 至 `08:00` 支持跨午夜，或 `12:00` 至 `14:00` 日间维护）。
2. 默认勾选「严重告警（critical / error）穿透静默」，确保线上 P0 故障不被漏报；被静默的事件将记录为「静默抑制」。
3. 排障时在投递日志详情点击「一键重放」，系统会自动绕过静默与去重窗口确保必达。

## 3. 出站 HTTP Webhook 转发（动作 C）
1. 在规则编辑抽屉开启「动作 C：出站 HTTP Webhook 转发」。
2. 填写目标 `http://` 或 `https://` 地址、请求方式（`POST` / `PUT`）、可选自定义请求头（敏感头日志自动脱敏）与 JSON 模板（留空发送标准化事件 JSON）。
3. 可配置超时（1000–15000ms）与最大重试次数（0–3 次，仅对网络错误、HTTP 429 和 5xx 进行指数退避重试）。
