---
id: errors.navigation.menu-map
title: 异常追踪界面导航与入口分布
type: menu-map
feature: errors
scope: end-user
locale: zh
aliases:
  - 异常追踪入口在哪
  - SourceMap 在哪里上传
  - 哪里查看配额和清理样本
  - 怎么导出异常 CSV 或打印周报
related_tools: [getMe, getDashboard, listIssues]
related_pages: [application]
prerequisites:
  - 应用中心已启用异常追踪应用
negative:
  - 不提供免登录外部访问入口
last_verified: v0.1.0
---

# 异常追踪界面导航

从工作台「应用中心」打开「异常追踪」，顶部提供 4 个主工作区标签页：

## 1. 问题（Issues）
- 顶部 4 张 KPI 卡片：待处理问题、版本回归、近 24h 事件、已采样样本与总事件数；
- 工具栏支持按项目、状态、环境、优先级、版本组合筛选与搜索，右上角提供「导出 CSV（防公式注入）」与「打印周报」；
- 勾选多个问题可打开「合并问题预览」抽屉；点击任意问题行打开右侧详情抽屉（查看脱敏堆栈、切换样本、指派维护人、标记修复版本、定时静默、群通知与转任务）。

## 2. 趋势（Trends）
- 按 24 小时 / 7 天 / 14 天 / 30 天查看与样本留存解耦的小时级异常柱状趋势图、版本部署标记与高频问题排行。

## 3. 版本（Releases）
- 查看按部署序号 `deploy_seq` 倒序排列的版本列表，支持登记新版本、双版本差异对比及离线 SourceMap 制品上传与管理。

## 4. 接入设置（Setup）
- 管理项目配置、Origin 白名单、密钥轮换、轻量 JSON 上报契约示例、一键自检、离线批量导入、忽略规则模板以及配额与样本留存清理。
