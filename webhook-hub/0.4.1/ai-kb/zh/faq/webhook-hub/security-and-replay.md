---
id: webhook-hub.security-and-replay.faq
title: 验签失败（401）或投递失败如何排查与重放
type: faq
feature: webhook-hub
scope: end-user
locale: zh
aliases:
  - Webhook 返回 401 怎么办
  - 机器人发群消息失败怎么处理
  - 怎么重放失败的 Webhook 日志
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 webhook-hub 插件
last_verified: "0.4.0"
---

# 验签失败（401）或投递失败如何排查与重放

## 1. 收到 HTTP 401 验签拒绝
- 检查外部平台配置的 Secret 是否与连接器当前密钥完全一致（重置密钥后旧密钥会立即失效）。
- 核对请求头名称：GitHub 为 `X-Hub-Signature-256`，GitLab 为 `X-Gitlab-Token`，Gitea 为 `X-Gitea-Signature`，通用 JSON 为 `X-Webhook-Secret` 或 `X-Signature-256`。

## 2. 群消息推送失败
- 确认「集成助手」机器人已加入目标群组。管理员重新保存对应路由规则时系统会自动尝试将机器人拉入群组；若群主限制了拉人权限，请由群主手动邀请「集成助手」入群。

## 3. 一键重放与转为任务
- 在「投递日志」页点击任意记录展开详情抽屉，管理员可点击「一键重放」按当前最新路由规则重新执行；任意有权限成员也可点击「转为 DooTask 任务」预填原生新建任务弹窗。
