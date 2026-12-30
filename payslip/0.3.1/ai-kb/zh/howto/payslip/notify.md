---
id: payslip.notify.howto.zh
title: 通知设置、催办与通知失败
type: howto
feature: payslip
scope: admin
locale: zh
aliases:
  - 工资条通知怎么设
  - 通知模板占位符
  - 员工没看工资条怎么催
  - 通知发送失败重发
related_tools: []
prerequisites:
  - 需要管理员身份
negative:
  - 通知靠 DooTask 机器人私信，机器人未就绪会通知失败
last_verified: v1.7.90
---

# 通知设置、催办与通知失败

## 通知方式
通知通过 DooTask 机器人私信发送。机器人在首次发送时自动创建并保存凭据，通常无需手动配置 token。

## 通知模板
- 「通知模板」可自定义发放 / 重发的私信文案，编辑时右侧实时预览。
- 支持占位符并自动替换：{nickname} 员工昵称、{period} 工资月份、{gross} 应发合计、{deduction} 扣除合计、{net} 实发、{remark} 备注。

## 催办与重发
- 「未查看」列出已发放但员工尚未打开的工资条，可对员工「催办」再发一条提醒私信。
- 「通知失败」列出私信未送达的记录（多因机器人未就绪或员工不可达），可在此重发。

## 不支持
- 机器人未就绪或员工不可达时会进入「通知失败」，需稍后重发。
