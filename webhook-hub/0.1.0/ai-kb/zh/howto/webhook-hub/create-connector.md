---
id: webhook-hub.create-connector.howto
title: 如何创建入站连接器并配置外部 Webhook
type: howto
feature: webhook-hub
scope: admin
locale: zh
aliases:
  - 怎么接入 GitHub Webhook
  - 怎么配置 Sentry 或 Prometheus 告警到 DooTask
related_tools: []
related_pages: [application]
prerequisites:
  - 具备 webhook-hub 管理员权限
last_verified: "0.1.0"
---

# 如何创建入站连接器并配置外部 Webhook

## 操作步骤
1. 打开应用「集成与自动化中心」，点击右上角「新建连接器」。
2. 选择对应的来源平台模板（GitHub / GitLab / Gitea / Sentry / Prometheus / 通用 JSON），填写连接器名称与可选自定义 Slug 后创建。
3. 打开该连接器的「基础信息与密钥」页签，复制生成的公开免登录入站 URL（`/apps/webhook-hub/hooks/<slug>`）和签名密钥（Secret）。
4. 参照「接入指引」页签中的平台步骤，将入站 URL 与 Secret 填入对应外部平台（如 GitHub Settings -> Webhooks）。
5. 切换到「路由规则」页签新增至少一条规则，选择目标 DooTask 群组或成员；保存后点击「测试模拟」发送样例事件即可立即验证推送效果。
