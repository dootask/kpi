---
id: asset-hub.plugin.concept
title: 资产管理插件的部署与配置
type: concept
feature: asset-hub
scope: super-admin
locale: zh
aliases:
  - 资产管理插件怎么部署
  - 资产管理的数据存在哪里
  - 资产管理插件需要什么版本
  - 怎么配置资产管理的管理员和审批员
related_tools: []
related_pages: [application]
last_verified: v1.7.90
---

# 资产管理插件的部署与配置

资产管理（Asset Hub）以 DooTask 插件形式部署，应用标识为 `asset-hub`。它是一个独立容器服务，被注入到 DooTask 工作台中。本说明面向负责安装与配置的管理员。

## 部署元信息

- 镜像：`dootask/asset-hub`，版本随发布跟随 DooTask 插件版本，不要硬编码具体数字。
- 数据存储：使用 SQLite，数据持久化在数据卷 `asset-hub-data`（容器内挂载到 `/app/data`）。
- 访问前缀：所有页面与接口挂载在 `/apps/asset-hub` 路径下，由 nginx 反向代理到容器的 3000 端口。
- 版本要求：需要 DooTask 主程序 1.11.0 及以上版本（新版应用窗口与应用令牌）。
- 身份校验：在 DooTask 里打开时，插件用 DooTask 签发的应用令牌验明当前用户，不能脱离 DooTask 直接访问。
- 借用逾期提醒：每小时检查一次，以系统消息提醒登记借用的人。定时检查借用插件自动创建的「资产管理」机器人身份调用 DooTask，机器人在首次登记借用或管理员手动触发提醒时创建，不要删除它。

## 菜单与权限配置

- 菜单注入：安装后在应用区注入「资产管理 / Assets」入口。
- 权限由安装时的环境变量配置：
  - `ASSET_HUB_ADMIN_USER_IDS`：管理员名单；留空时自动回退由 DooTask 系统管理员担任。
  - `ASSET_HUB_APPROVER_USER_IDS`：审批员名单。
  - 未列入上述名单的人即普通用户。
- `ASSET_HUB_SKIP_SEED`：是否跳过示例数据，仅在首次安装时生效。

## 不支持

- 配置了管理员名单后，不在名单中的用户不会自动获得管理员权限；仅在管理员名单留空时自动回退由 DooTask 系统管理员担任。
- 数据不存外部数据库；删除 `asset-hub-data` 数据卷会导致资产与耗材数据丢失。

角色与能力的整体说明见 [[asset-hub.concept]]，入口与可见性见 [[asset-hub.entry.menu-map]]。
