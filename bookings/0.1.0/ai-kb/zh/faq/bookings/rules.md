---
id: bookings-faq.rules
title: 预约排期常见问题（防超卖、改期与会前提醒）
type: faq
feature: bookings
scope: end-user
locale: zh
aliases:
  - 两人同时抢一个时间槽会冲突吗
  - 外部访客如何改期或取消预约
  - 会前提醒什么时候发
related_tools: []
related_pages: [application]
prerequisites: []
last_verified: "0.1.0"
---

# 预约排期常见问题

## 两人同时预约同一个时间槽会重复吗？
不会。后端在创建预约与改期时使用 SQLite `BEGIN IMMEDIATE` 事务加锁校验，重新核对单日上限、接待人已有预约与前后缓冲时间；若已被抢先占满会立即返回冲突提示并引导刷新时间槽。

## 外部访客怎么自助改期、取消或加入日历？
预约成功后页面会生成唯一预约编号（如 `BK-20260001`）与私密管理链接（`/apps/bookings/manage/<token>`），访客无需登录即可随时打开该链接查看会议信息、下载标准 `.ics` 日历文件、自助改期或取消预约。

## 会前提醒如何触发？
内置每分钟定时任务自动扫描即将在 15 分钟内开始的已确认预约，通过应用机器人向对应接待人发送带深链按钮的 Markdown 卡片提醒（每条预约仅提醒一次，改期后会重置提醒状态）。
