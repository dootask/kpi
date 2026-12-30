---
id: tables-entry.menu-map
title: 多维表格功能入口与导航
type: menu-map
feature: tables
scope: end-user
locale: zh
aliases:
  - 多维表格在哪里打开
  - tables 插件入口在哪
  - 多维表格 AI 入口和公开分享在哪
related_tools: [ping, list-workbooks, get-table-share]
related_pages: [application]
prerequisites:
  - 应用市场已启用 tables（多维表格）插件
last_verified: "0.2.2"
---

# 多维表格功能入口与导航

## 主入口
- **应用列表 → 多维表格（Tables）**：位于 DooTask 左侧「应用」菜单栏，挂载路径为 `/apps/tables/`，支持沉浸式全屏页签打开及独立弹窗弹出（`popout`）。
- **对外只读公开页**：开启公开分享后，外部访客或内嵌文档可直接访问 `/apps/tables/s/{token}`（附加 `?embed=1` 可隐藏外框用于 iframe 嵌入）。

## 页面主要区域
- **左侧工作簿与数据表栏**（支持拖拽调节宽度并记忆，双击复位）：切换工作簿、从 5 套内置模板快速创建、使用 **「AI 一句话建表」** 唤起 AI 助手自动建表，以及新建或导入数据表。
- **顶部视图与工具栏**：
  - **多视图切换与管理**：在多个已保存的表格/看板视图间切换，支持新建、重命名、复制、删除视图及配置列显隐（`hidden_field_ids`）。
  - **条件格式**：打开条件格式规则面板，添加或启停基于 MoonBit 布尔公式的行/单元格高亮规则。
  - **AI 分析此表**：一键将当前表结构与汇总上下文发给 DooTask AI 助手，直接执行查表聚合与分析。
  - **数据导入导出与分享**：支持 Excel/CSV 导入、真 `.xlsx` 导出、「分享汇总到群聊」以及「公开只读分享」（生成链接、设置密码/有效期/绑定视图、复制 iframe 嵌入代码）。
- **主数据区**：在线单元格编辑、图片字段选图与大图预览、从 Excel / 飞书多行 `Ctrl+V` 粘贴、`Tab / Enter / 方向键` 键盘导航、新建记录抽屉（带实时公式预览）、公式编辑器（内含 **「AI 帮写公式」** 入口）与关联任务快捷跳转。
