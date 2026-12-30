---
id: tables-dootask-collaboration.howto
title: 如何使用 AI 查表聚合、对外公开只读分享以及 DooTask 群聊任务联动
type: howto
feature: tables
scope: end-user
locale: zh
aliases:
  - AI 助手怎么查询统计多维表格
  - 怎么对外分享只读表格链接或嵌入 iframe
  - 多维表格怎么关联 DooTask 任务
  - 怎么把表格汇总发到群里
related_tools: [query-table, create-record, update-record, get-table-share, update-table-share, rotate-table-share, list-dootask-dialogs, share-table-to-dialog]
related_pages: [application]
prerequisites:
  - 已在 DooTask 内打开多维表格插件
  - 群聊分享与任务关联需应用已授予 `dialog/lists`、`dialog/msg/sendtext` 与 `project/lists` 权限
last_verified: "0.2.2"
---

# 如何使用 AI 查表聚合、对外公开只读分享以及 DooTask 群聊任务联动

## AI 助手查表统计与写入（推荐工作流）
1. **高效查询与聚合（`query-table`）**：AI 助手分析或统计数据时，优先调用 `POST /api/tables/{id}/query`，支持：
   - 关键词搜索（`keyword`）与多条件组合筛选（`filters`，支持 `eq`/`neq`/`contains`/`not_contains`/`gt`/`gte`/`lt`/`lte`/`is_empty`/`is_not_empty`，同时支持原始列与公式计算列）。
   - 按任意列排序（`sort`）、分组（`group_by`）以及 `sum`/`avg`/`min`/`max`/`count`/`empty` 聚合统计（`aggregations`）。
   - 仅需汇总指标时设 `include_records: false`；返回记录的 `values` 直接以可读字段名为键、单选自动转标签文本、公式列返回实时计算值。
2. **自然字段名写入**：调用 `create-record`、`batch-create-records` 或 `update-record` 时，`cells` 既支持 `field.id` 也直接支持中文/英文**字段名**（支持去空格忽略大小写兜底），`select`/`multi_select` 字段可直接传选项展示标签（如 `"品类": "硬件设备"`、`"审批状态": "待审批"`），后端会自动映射为选项 ID。
3. **插件内 3 处 AI 直达入口**：在工具栏点击「AI 分析此表」、公式编辑器点击「AI 帮写公式」或在侧栏点击「AI 一句话建表」，自动携带当前表上下文唤起 DooTask AI 助手。

## 对外公开只读分享与 iframe 嵌入
1. 在数据表工具栏点击「公开分享」，开启开关即可生成只读链接 `/apps/tables/s/{token}`（对应 `PUT /api/tables/{id}/share`）。
2. 可按需配置安全策略：
   - **访问密码**：设置密码后访客需输入密码才可查看（支持随时更新或通过 `clear_password: true` 清除）。
   - **过期时间（`expires_at`）**：到期后链接自动失效并返回 `410 SHARE_EXPIRED`。
   - **绑定视图（`view_id`）**：仅公开指定视图筛选/排序后的记录，避免暴露未审批或内部草稿行。
   - **导出控制（`allow_export`）**：控制外部访客是否可下载 `.xlsx`。
   - **重置链接（`rotate-table-share`）**：一键换发新 `token`，旧链接立刻作废；公开数据会自动剥离成员邮箱等内部敏感字段。
3. **嵌入外部页面**：在分享弹窗一键复制带 `?embed=1` 参数的 `<iframe>` 代码，隐藏外框清爽嵌入文档、看板或门户网站。

## 关联 DooTask 任务、群聊汇总与多人实时同步
- **关联任务**：在 `task` 字段单元格中关联或新建 DooTask 任务（自动以结构化 HTML 段落填充字段详情），同步保存 `linked_task_id` 与任务名称。
- **一键分享汇总到群聊**：点击「分享」切换至「分享到群聊」，通过 DooTask 原生选群器选择目标群聊并发送自动生成的统计摘要（`share-table-to-dialog`）。
- **多人实时同步（SSE）**：页面自动订阅事件流，他人增删改记录或更新视图/条件格式时即时同步刷新。
