---
id: contracts-permissions.faq
title: 合同可见权限与到期预警常见问题
type: faq
feature: contracts
scope: end-user
locale: zh
aliases:
  - 为什么看不到其他人的合同
  - 合同到期提醒会重复发吗
  - 如何测试机器人预警
related_tools: []
related_pages: [application]
prerequisites:
  - 已安装 contracts 插件
last_verified: "0.1.0"
---

# 合同可见权限与到期预警常见问题

## 为什么普通成员看不到全部合同？
为保护企业商务与财务隐私，仅在应用商店 `CONTRACT_ADMINS` 中指定的合同管理员（以及 系统管理员）可查看全公司合同台账与财务统计；普通成员默认仅查看自己负责、抄送或创建的合同。

## 到期提醒和逾期提醒会每天轰炸吗？
不会。系统内置去重机制：合同到期按 30 天、15 天、7 天及过期梯度各推送一次；分期逾期按第 1 天、第 7 天、第 30 天梯度推送，绝不重复轰炸。

## 如何验证机器人预警通道？
进入顶部「提醒与设置」页签，点击「发送测试预警」即可立即向当前用户的私聊发送一条带直达按钮的测试卡片。
