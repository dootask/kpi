---
id: tables-common.faq
title: 多维表格常见问题（公式报错、编辑冲突与初始化设置）
type: faq
feature: tables
scope: end-user
locale: zh
aliases:
  - 提示循环引用怎么办
  - 编辑时提示版本冲突怎么处理
  - 首次启动不想生成示例工作簿怎么设置
  - 如何配置多维表格管理员
related_tools: [validate-formula, ping]
related_pages: [application]
prerequisites:
  - 已安装 tables 插件
last_verified: "0.1.0"
---

# 多维表格常见问题

## 保存公式列时提示循环引用（CIRCULAR_REF）怎么办？
当公式直接引用自身（如 `{A} + 1`）或形成间接闭环（如 `A` 引用 `B`、`B` 又引用 `A`）时，后端会在保存阶段拦截并返回循环路径。请调整公式依赖，使公式列构成无环有向图（DAG）。

## 多人同时修改同一行时提示版本冲突（409 VERSION_CONFLICT）怎么办？
每条记录都维护递增版本号 `version`。若提交修改时该行已被他人更新，后端会拒绝覆盖并在错误响应中返回最新记录（`error.latest`），前端刷新最新内容后再次确认提交即可，避免静默丢数据。

## 如何配置多维表格管理员？
在应用市场插件配置中设置 `TABLES_ADMIN_USER_IDS` 选择管理员用户并重启应用；留空时默认由 DooTask 系统管理员（用户角色含 `admin`）自动获得管理员身份。

## 首次启动如何以空白工作区开始？
在应用市场插件配置中将「示例工作簿（`TABLES_SKIP_SEED`）」切换为「以空白工作区启动（`true`）」。该选项仅在首次启动且数据库尚无任何工作簿时生效。
