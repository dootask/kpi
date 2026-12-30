---
id: oncall-swaps-and-handovers.howto
title: 如何发起换班代班及填写值班交接单
type: howto
feature: oncall
scope: end-user
locale: zh
aliases:
  - 怎么申请换班或代班
  - 交接单遗留项怎么转成任务
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 oncall 插件
negative: []
last_verified: "0.2.0"
---

# 如何发起换班代班及填写值班交接单

## 发起换班 / 代班
1. 在「排班日历」点击任意排班格子，或前往「换班与交接」点击「发起换班 / 代班」。
2. 选择类型：「换班（互换班次）」需同时选择双方班次，「代班（请同事顶班）」选择顶班同事即可。
3. 填写原因并提交，系统会通过「值班助手」机器人发送消息卡片给对方，并实时更新对方的应用菜单角标。
4. 对方点击卡片直达页面并点「同意」后，排班表自动原子更新并通知双方。

## 填写值班交接单并转 DooTask 任务
1. 在「换班与交接」点击「新建交接单」，选择排班组、日期、本班次状态（正常 / 有告警 / 待跟进）并填写摘要与遗留项列表。
2. 对任意未闭环的遗留项，点击「转 DooTask 任务」即可弹出预填好标题与内容的 DooTask 新建任务窗口。
