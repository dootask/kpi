---
id: announcements.public-and-embed.faq
title: 对外公开链接与 iframe 嵌入常见问题
type: faq
feature: announcements
scope: end-user
locale: zh
aliases:
  - 公告怎么对外分享
  - 公开公告会泄露已读名单吗
  - 公告如何用 iframe 嵌入外部网站
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 announcements 插件
last_verified: "0.2.1"
---

# 对外公开链接与 iframe 嵌入常见问题

## 公开链接会泄露内部已读名单或评论吗？
不会。对外公开只读页（`/apps/announcements/p/<token>`）与内部数据严格隔离，仅展示公告标题、分类、发布时间、正文与绑定附件，绝不返回已读/未读名单及内部评论。

## 如何以 iframe 嵌入外部系统或门户？
在公告详情页点击 **分享 / 嵌入**，开启「对外公开链接」后，可在弹窗中配置 `hideHeader=1`、主题（`light` / `dark`）与语言（`zh` / `en`），一键复制带匹配 `color-scheme` 的 `<iframe>` 代码。嵌入模式下页面自动透明并持续向父页发送 `{ type: 'dootask:announcements:resize', height }` 高度消息。
