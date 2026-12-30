---
id: tables-overview.concept
title: 多维表格（Tables）是什么
type: concept
feature: tables
scope: end-user
locale: zh
aliases:
  - 多维表格插件有什么功能
  - tables 是干什么的
  - DooTask 多维表格支持哪些字段和视图
related_tools: [list-workbooks, list-templates, get-table]
related_pages: [application]
prerequisites:
  - 应用市场已安装 tables（多维表格）插件
negative:
  - 暂不支持跨工作簿引用查询（Lookup/Rollup）或外部数据库连接同步
last_verified: "0.1.0"
---

# 多维表格（Tables）是什么

## 定义
多维表格（`tables`）是 DooTask 的原生轻量化多维数据协作插件，采用 MoonBit 1.0 Native 单二进制后端与同构公式引擎，支持团队以「工作簿 → 数据表 → 字段与记录」结构管理台账、库存、排期、需求与预算。

## 核心能力
- **10 种专业字段类型**：文本（`text`）、数字/货币/百分比（`number`）、单选（`select`）、多选（`multi_select`）、日期（`date`）、复选框（`checkbox`）、成员（`member`）、链接（`url`）、DooTask 关联任务（`task`）及实时公式（`formula`）。
- **50 个同构实时公式函数**：前后端共用同一套 MoonBit 公式引擎，支持数学、逻辑、文本与日期函数，多公式列按拓扑依赖自动级联重算。
- **5 套开箱即用业务模板**：内置「采购与供应链台账」「轻量进销存管理」「新媒体内容排期」「研发需求与迭代追踪」「市场活动预算核算」，首次启动默认预置采购与进销存 2 套带实时公式的示例工作簿。
- **多视图与实时协作**：支持表格视图与按单选列分组的看板视图，并通过 SSE 实时广播记录与列结构变更，配合记录版本号（乐观锁）避免多人覆盖冲突。
