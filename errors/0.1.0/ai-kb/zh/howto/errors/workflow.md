---
id: errors.workflow.howto
title: 接入上报、上传离线 SourceMap 与标记版本修复
type: howto
feature: errors
scope: end-user
locale: zh
aliases:
  - 怎么接入异常上报
  - 如何上传 SourceMap 还原堆栈
  - 如何标记问题在某版本修复
  - 怎么批量导入离线异常样本
related_tools: [getDashboard, listIssues, compareReleases]
related_pages: [application]
prerequisites:
  - 已在工作台拥有项目开发或维护权限
negative:
  - 审计角色仅可只读查看脱敏记录，无法修改问题状态或轮换密钥
  - 不开放匿名公开分享页或匿名二维码
last_verified: v0.1.0
---

# 接入上报与排障处理流程

## 1. 接入自有轻量上报契约
1. 进入顶部「接入设置」标签页，选择或新建项目，记录上报地址 `POST /apps/errors/ingest/v1/events` 与项目密钥（可通过「轮换上报密钥」重新生成，明文仅展示一次）。
2. 按需配置来源 Origin 白名单与日事件配额（默认 5 万/日，单事件上限 64 KB）。
3. 点击「发送自检事件」可立即验证入站连通性与自动脱敏效果；也可通过「离线批量导入」粘贴 JSON 事件数组验证归并。

## 2. 上传离线 SourceMap 还原压缩堆栈
1. 切到「版本」标签页，先登记新版本（系统自动分配递增 `deploy_seq`）。
2. 点击「上传 SourceMap」，选择目标版本、填写堆栈中对应的压缩文件名（如 `assets/checkout.min.js`）并上传本地 `.map` 文件。
3. 打开对应问题详情抽屉，在「脱敏堆栈」中即可切换查看离线还原后的原始源码行列与函数名。

## 3. 处理问题与工作台联动
- 在问题详情抽屉中可从组织架构选定维护人、调整优先级，或标记「已在某版本修复」。
- 支持向指定群聊发送仅含错误类别与计数的脱敏提醒，以及一键「转任务」预填最小脱敏栈与受权链接。
