---
id: asset-hub.entry.menu-map
title: 在哪里打开资产管理
type: menu-map
feature: asset-hub
scope: end-user
locale: zh
aliases:
  - 资产管理在哪里打开
  - 找不到资产管理入口怎么办
  - 手机上怎么进资产管理
  - 资产管理菜单看不到
related_tools: []
related_pages: [application]
last_verified: v1.7.90
---

# 在哪里打开资产管理

资产管理（Asset Hub）安装后，会在 DooTask 的应用区出现一个名为「资产管理 / Assets」的入口。点击它即可打开插件。

## 入口路径

- 桌面端：在 DooTask 应用列表中找到「资产管理」并点击进入。
- 移动端：在应用入口同样能找到「资产管理」，点击后以全屏方式打开。
- 打开后地址位于 `apps/asset-hub` 路径下，界面语言跟随 DooTask 当前语言。

## 加载方式

- 插件以内嵌网页形式在 DooTask 工作台内打开，不会跳出到外部浏览器。
- 采用沉浸式打开，进入后占满工作区，提供完整的资产管理操作界面。
- 主题（浅色/深色）跟随 DooTask 当前主题自动切换。

## 权限可见性

- 是否能进入由 DooTask 应用权限决定；进入后看到的功能取决于角色。
- 管理员能看到系统管理、新增资产等管理功能；审批员能处理分配给自己的审批；普通用户主要提交申请、查看与自己相关的数据。角色说明见 [[asset-hub.concept]]。

## 看不到入口怎么办

- 确认插件已由管理员安装；安装与配置说明见 [[asset-hub.plugin.concept]]。
- 确认 DooTask 主程序版本满足要求（高于 1.4.81）。
- 刷新工作台或重新登录后再查看应用区。

## 不支持

- 不能脱离 DooTask 直接用浏览器访问插件页面。
- 没有应用访问权限的用户看不到该入口，且不能在插件内自助开通。
