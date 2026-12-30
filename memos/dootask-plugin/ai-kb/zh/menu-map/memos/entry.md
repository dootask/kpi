---
id: memos.entry.menu-map
title: Memos 笔记入口
type: menu-map
feature: memos
scope: end-user
locale: zh
aliases:
  - Memos 在哪
  - 怎么打开 Memos
  - 找不到 Memos
  - 笔记入口
  - memos 应用入口
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 memos 插件
negative:
  - 主程序不内置 Memos，未装插件时入口不会出现
  - 入口对所有登录用户可见，不要求管理员权限
last_verified: v1.11.0
---

# Memos 笔记入口

## 路径
Memos 由独立插件（应用市场 app id `memos`）提供，安装后在应用中心注册一个菜单项：

- 桌面端：左侧栏「应用」→「Memos 笔记」（对应 URL `apps/memos/`）
- 移动端：底部 Tabbar「应用」→「Memos 笔记」
- 打开时自动用 DooTask 帐号登录，主题、语言跟随 DooTask

## 加载方式
- 默认整页打开，带 DooTask 标题栏，右上角胶囊「···」可改成窗口打开；桌面客户端可用⌘ / Ctrl + 点击在独立窗口打开
- 点胶囊「×」收起应用（内容保留，在左侧「已打开的应用」里点回来）；胶囊「···」→「关闭应用」才真正关闭

## 权限要求
- 所有已登录的 DooTask 用户可见可用
- 是否成为 Memos 管理员，由安装时的「管理员」配置决定（留空时自动回退由 DooTask 系统管理员担任，其余用户为普通成员）

## 看不到入口怎么办
1. 确认应用市场已安装 `memos` 插件
2. 容器首次启动需要拉取镜像，可能等待几分钟
3. 刷新页面或重新登录 DooTask 让菜单生效

## 相关
- 插件元信息：[[memos.plugin.concept]]
- Memos 是什么：[[memos.concept]]
- 写一条 memo：[[memos.create.howto]]
