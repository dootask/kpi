---
id: l10n.navigation.menu-map
title: 多语翻译界面入口与功能导航地图
type: menu-map
feature: l10n
scope: end-user
locale: zh
aliases:
  - 多语翻译在哪里打开
  - 翻译台和质检发布入口在哪
  - 术语库和成员权限在哪里配置
related_tools: [getMe, listProjects, getProjectDetail]
related_pages: [application]
prerequisites:
  - 工作台应用中心已安装多语翻译应用
negative:
  - 公开匿名用户无法直接访问源语言包下载入口
last_verified: v0.1.0
---

# 多语翻译入口与功能地图

## 应用入口

- 在工作台「应用中心」点击「多语翻译」进入主工作台，顶部提供四个一级视图：

## 四大视图分工

1. **项目（Projects）**：查看全局覆盖率与硬错 KPI、创建或编辑项目、配置「成员与权限」（通过组织架构选人并限定授权语种）、管理 JSON/YAML/PO/XLIFF 语言包组件、触发「导入源文件」差异预览与单语言无损导出，以及生成需登录访问的深链二维码/嵌入代码。
2. **翻译台（Workbench）**：按组件、语言、状态（未译/待更新/待校对/质检硬错/已废弃）筛选词条，桌面端采用双语并列编辑器与右侧术语/翻译记忆建议栏，支持 `⌘S` 存草稿、`⌘↵` 保存并下一条、`Alt+↑/↓` 切换、批量认领、逐句历史、讨论评论与一键转工作台任务。
3. **术语记忆（Glossary & TM）**：维护项目术语、禁译词（DNT）与禁用词，支持 UTF-8 BOM CSV 导出；切换查看本项目严格隔离的已审核翻译记忆库。
4. **质检发布（QA & Releases）**：查看各语言覆盖率矩阵与发布阻断清单（点击阻断行直达翻译台对应词条）、向通知群播报阻断进度、导出完整 ZIP 与缺失报告 CSV、打印 A4 发布核对单，以及冻结不可变版本快照。
