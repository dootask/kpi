---
id: forms-entry.menu-map
title: 表单与问卷入口在哪
type: menu-map
feature: forms
scope: end-user
locale: zh
aliases:
  - 表单与问卷在哪里打开
  - 怎么进入问卷系统
  - forms 应用入口在哪
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 forms 插件
negative:
  - 公开填写页无需从应用中心进入，直接访问分享链接即可
last_verified: "0.1.0"
---

# 表单与问卷入口在哪

## 路径
- 桌面端：左侧导航栏 →「应用」→「表单与问卷」
- 移动端：底部导航栏 →「应用」→「表单与问卷」
- 公开填写页：直接访问表单分享链接 `/apps/forms/f/<shareToken>`（对外公开模式免登录）

## 权限要求
- 所有已登录 DooTask 成员均可打开「表单与问卷」创建与管理表单
- 管理员可在应用安装参数 `FORMS_ADMIN_USER_IDS` 中配置表单管理员（留空默认由系统管理员担任）

## 不支持
- 公开填写页无需登录 DooTask，但仅内部成员模式的表单需在 DooTask 内打开
