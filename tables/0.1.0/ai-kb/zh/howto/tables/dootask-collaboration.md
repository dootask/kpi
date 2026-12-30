---
id: tables-dootask-collaboration.howto
title: 如何关联 DooTask 任务并分享汇总到群聊
type: howto
feature: tables
scope: end-user
locale: zh
aliases:
  - 多维表格怎么关联 DooTask 任务
  - 怎么把表格汇总发到群里
  - 多人同时编辑会实时同步吗
related_tools: [list-dootask-dialogs, share-table-to-dialog, update-record]
related_pages: [application]
prerequisites:
  - 已在 DooTask 内打开多维表格插件
  - 应用已授予 `dialog/lists`、`dialog/msg/sendtext` 与 `project/lists` 权限
last_verified: "0.1.0"
---

# 如何关联 DooTask 任务并分享汇总到群聊

## 关联 DooTask 任务
1. 在数据表中添加类型为 **关联任务（`task`）** 的字段（采购台账与研发需求模板已默认内置「关联任务」列）。
2. 在对应记录单元格中关联或一键创建 DooTask 项目任务，系统会自动在记录中同步保存 `linked_task_id` 与任务名称，方便在台账与任务详情之间快速跳转追踪。

## 一键分享汇总到 DooTask 群聊
1. 在数据表工具栏点击「分享汇总到群聊」。
2. 从弹出的群聊选择器中挑选目标群组或同事私聊（后端经当前用户令牌拉取 `GET /api/dootask/dialogs`）。
3. 确认自动生成的 Markdown 统计摘要（支持自定义标题与正文）后点击发送，消息将以当前用户身份直接推送到所选 DooTask 会话。

## 多人实时同步（SSE）
打开数据表后，前端会自动申请短期 SSE 令牌并建立事件流订阅。当其他成员新增、修改、删除记录或调整列结构时，页面会即时收到 `record.created`、`record.updated`、`record.deleted`、`schema.updated` 推送并同步刷新。
