---
id: test-hub-overview.concept
title: 测试用例与发版质检是什么
type: concept
feature: test-hub
scope: end-user
locale: zh
aliases:
  - 测试用例插件有什么功能
  - test-hub 是干什么的
  - 发版质检怎么用
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 test-hub 插件
negative:
  - 暂不支持直接运行自动化 UI/接口测试脚本
last_verified: "0.1.0"
---

# 测试用例与发版质检是什么

## 定义
测试用例与发版质检（`test-hub`）是面向 DooTask 产研与交付团队的轻量级 QA 质量保障插件，覆盖项目用例库维护、发版回归测试执行、失败一键提 Bug 双向追踪与发版质量门禁报告全流程。

## 核心能力
- **项目隔离用例库**：对接当前成员有权限的 DooTask 项目，支持多级模块目录树、结构化步骤与预期结果、批量操作与标准 Excel（`.xlsx`）导入导出。
- **测试计划与执行工作台**：发版前一键勾选模块生成不可变用例快照，在执行台逐条标记通过/失败/阻塞/跳过，实时统计五色分段进度条与通过率。
- **一键提 Bug 双向联动**：标记失败或阻塞时，可一键唤起 DooTask 新建任务并自动预填复现步骤与关联项目，或绑定已有任务 ID 同步其完成状态。
- **发版质检与群验收报告**：根据未解决 P0 失败用例自动给出「建议通过 / 有风险 / 禁止发版」门禁结论，支持推送机器人验收卡片与导出双工作表 Excel 报告。
