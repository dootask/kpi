---
id: tables-common.faq
title: 多维表格常见问题（公式报错、AI 查表、公开分享与编辑冲突）
type: faq
feature: tables
scope: end-user
locale: zh
aliases:
  - 提示循环引用怎么办
  - 编辑时提示版本冲突怎么处理
  - 公开分享链接打不开或提示 403 410 怎么办
  - AI 写记录时必须传 field_id 吗
  - 首次启动不想生成示例工作簿怎么设置
related_tools: [validate-formula, query-table, get-table-share, ping]
related_pages: [application]
prerequisites:
  - 已安装 tables 插件
last_verified: "0.2.0"
---

# 多维表格常见问题

## AI 读写记录时必须先查 field_id 和单选 option_id 吗？
不需要（v0.2.0 起已全面支持 AI 友好写入）。调用 `create-record`、`batch-create-records` 或 `update-record` 时，`cells` 可直接用字段名作键（如 `"采购项目"`、`"含税总价"`），`select`/`multi_select` 可直接传选项标签名（如 `"硬件设备"`、`"待审批"`），服务端会自动解析映射；查询与汇总请直接调用 `query-table`（`POST /api/tables/{id}/query`）。

## 公开分享链接打开提示 403、404 或 410 怎么办？
- **403 `PASSWORD_REQUIRED` / `INVALID_PASSWORD`**：该分享链接已启用密码保护，请输入正确密码（API 访问可通过请求头 `X-Share-Password` 或查询参数 `?password=` 传入）。
- **410 `SHARE_EXPIRED`**：分享链接已超过管理员设置的 `expires_at` 过期时间，请在表格「公开分享」设置中延长或清空有效期。
- **404 `SHARE_NOT_FOUND`**：分享已关闭、数据表已删除或链接令牌已被重置（Rotate），请获取最新分享链接。

## 保存公式列时提示循环引用（CIRCULAR_REF）怎么办？
当公式直接引用自身（如 `{A} + 1`）或形成间接闭环（如 `A` 引用 `B`、`B` 又引用 `A`）时，后端会在保存阶段拦截并返回循环路径。请调整公式依赖，使公式列构成无环有向图（DAG）。

## 多人同时修改同一行时提示版本冲突（409 VERSION_CONFLICT）怎么办？
每条记录都维护递增版本号 `version`。若提交修改时该行已被他人更新，后端会拒绝覆盖并在错误响应中返回最新记录（`error.latest`），刷新最新内容后再次确认提交即可，避免静默丢数据。

## 如何配置多维表格管理员或以空白工作区启动？
- **管理员**：在应用市场插件配置中设置 `TABLES_ADMIN_USER_IDS` 并重启应用；留空时默认由 DooTask 系统管理员（角色含 `admin`）担任。
- **空白启动**：在插件配置中将 `TABLES_SKIP_SEED` 设为 `true`（仅首次启动且数据库尚无任何工作簿时生效）。
