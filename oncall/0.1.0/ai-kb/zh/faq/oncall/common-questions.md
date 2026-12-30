---
id: oncall-common-questions.faq
title: 值班排班与轮值中心常见问题
type: faq
feature: oncall
scope: end-user
locale: zh
aliases:
  - 怎么通过接口查当前值班人
  - 为什么换班后菜单角标没自动清空
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 oncall 插件
negative: []
last_verified: "0.1.0"
---

# 值班排班与轮值中心常见问题

## 如何查询当前谁在值班？
- 在插件内：「排班日历」顶部的「当前当班」卡片会实时展示每个活跃排班组的主/备值班人与班次时段。
- 通过 AI 或跨插件调用：调用 `GET /apps/oncall/api/current-oncall?schedule=<slug_or_id>`（如 `schedule=ops-oncall`），省略 `schedule` 参数时返回全部活跃排班组的当前当班信息。

## 为什么打开插件后菜单角标没有自动清零？
本插件采用计数型角标（`badge_clear_on_open: false`），角标数字代表等待您确认的换班/代班申请数量。处理完待确认请求后，角标会自动更新或清零。

## 如何测试机器人值班提醒？
管理员可在「排班组管理」底部的「机器人值班提醒」卡片开启定时提醒，并点击「发送测试提醒」验证机器人通道是否畅通。
