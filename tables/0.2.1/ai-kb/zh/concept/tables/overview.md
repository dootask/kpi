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
  - DooTask 多维表格支持哪些字段、视图和 AI 能力
related_tools: [list-workbooks, list-templates, get-table, query-table]
related_pages: [application]
prerequisites:
  - 应用市场已安装 tables（多维表格）插件
negative:
  - 暂不支持跨工作簿引用查询（Lookup/Rollup）或外部数据库连接同步
last_verified: "0.2.1"
---

# 多维表格（Tables）是什么

## 定义
多维表格（`tables`）是 DooTask 的原生轻量化多维数据协作插件，采用 MoonBit 1.0 Native 单二进制后端与前后端同构 Wasm-GC/Native 公式引擎，支持团队以「工作簿 → 数据表 → 字段与记录」结构高效管理台账、库存、排期、需求与预算。

## 核心能力（v0.2.0）
- **11 种专业字段类型**：文本（`text`）、数字/货币/百分比（`number`）、单选（`select`）、多选（`multi_select`）、日期（`date`）、复选框（`checkbox`）、成员（`member`）、链接（`url`）、DooTask 关联任务（`task`）、实时公式（`formula`）以及图片附件（`image`，原生对接 DooTask 选图上传与大图预览）。
- **50 个同构实时公式函数与条件格式**：前后端共用同一套 MoonBit 公式引擎，支持数学、逻辑、文本与日期函数；多公式列按拓扑依赖自动级联重算，并可基于布尔公式配置**条件格式规则（`format_rules`）**实现整行或单列着色预警。
- **多自定义视图与高效表格录入**：每张数据表可保存多套自定义表格/看板视图（独立保存筛选、排序、分组及列显隐 `hidden_field_ids`），支持从 Excel / 飞书直接多行多列 `Ctrl+V` 粘贴与键盘连续导航。
- **AI 原生双向联动**：提供 `POST /api/tables/{id}/query` 服务端筛选、排序、分组与聚合统计接口，所有记录写入接口直接兼容中文/英文列名与单选/多选标签名；页面内置「AI 分析此表」「AI 帮写公式」「AI 一句话建表」3 处直达 DooTask AI 助手入口。
- **对外公开只读分享与实时协作**：支持生成 `/apps/tables/s/{token}` 只读公开分享页（可选密码保护、过期时间、绑定视图、导出开关与 `?embed=1` iframe 嵌入），内部编辑通过 SSE 实时同步并结合记录版本号乐观锁防止覆盖冲突。
- **5 套开箱即用业务模板**：内置「采购与供应链台账」「轻量进销存管理」「新媒体内容排期」「研发需求与迭代追踪」「市场活动预算核算」，均预置多套常用视图与条件格式预警规则。
