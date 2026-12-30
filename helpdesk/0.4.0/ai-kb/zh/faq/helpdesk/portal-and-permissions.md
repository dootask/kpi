---
id: helpdesk-portal-and-permissions.faq
title: 权限角色与外部客户隐私隔离常见问题
type: faq
feature: helpdesk
scope: end-user
locale: zh
aliases:
  - 普通员工能看到别人的工单吗
  - 外部客户会看到内部备注吗
  - 怎么指定客服坐席
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 helpdesk 插件
last_verified: "0.1.0"
---

# 权限角色与外部客户隐私隔离常见问题

## 普通员工能看到其他人的工单吗？
不能。未配置为坐席的普通成员只能提交内部工单，并仅可查看与回复自己提交的工单；坐席与系统管理员可查看受理全部队列工单并访问统计看板与 SLA 配置。

## 如何配置坐席成员？
在应用市场安装或配置 `helpdesk` 时，通过「坐席与管理员（`HELPDESK_AGENT_USER_IDS`）」选择成员即可；若留空，默认由所有 DooTask 系统管理员担任坐席。

## 外部客户会看到内部备注吗？
绝不会。外部进度查询接口（`/apps/helpdesk/api/public/track/<token>`）在服务端严格过滤 `visibility = 'internal'` 的备注记录，普通内部提交人同样无法看到坐席的内部备注。
