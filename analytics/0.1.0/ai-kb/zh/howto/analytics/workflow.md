---
id: analytics.workflow.howto
title: 接入采集脚本、构建漏斗与冻结分享报告
type: howto
feature: analytics
scope: end-user
locale: zh
aliases:
  - 怎么接入埋点脚本
  - 如何创建转化漏斗
  - 怎么分享或嵌入分析报告
  - 如何导入历史日汇总 CSV
related_tools: [getSiteSummary, runSavedFunnel, getIngestHealth]
related_pages: [application]
prerequisites:
  - 拥有站点管理员或分析员权限
negative:
  - 公开冻结分享页不支持任意维度下钻或原始事件下载
  - 历史 CSV 导入仅用于趋势对照，无法用于漏斗与留存
last_verified: v0.1.0
---

# 核心操作流程

## 1. 接入本地托管采集脚本

1. 在「站点」页新建或选择站点，配置域名允许表（如 `shop.example.com`）、路径模板规则（如 `^/orders/[0-9]+$ => /orders/:id`）以及 UTM 和自定义属性白名单。
2. 点击顶部「接入验证」打开调试抽屉，复制本地托管脚本 `/apps/analytics/sdk/pa.js` 代码段嵌入业务站点。
3. 使用调试抽屉的「模拟采集测试」发送测试事件，确认敏感字段（IP、查询串、表单值、非白名单属性）已在入库前被剥离，爬虫 UA 被过滤。

## 2. 构建有序漏斗与跟进任务

1. 进入「漏斗留存 → 有序漏斗」，点击「新建漏斗」依次配置步骤事件（例如 `page_view → add_to_cart → checkout_start → order_paid`）。
2. 查看整体转化率、步间流失与中位耗时；点击「转为任务」可将漏斗名、时间窗及同期变化幅度一键带入工作台任务创建弹窗。

## 3. 冻结分享、嵌入与历史导入

- **冻结分享**：点击「冻结分享」生成带时效与可选口令的冻结快照，支持「链接与二维码」与「嵌入网站（`?embed=1&hideHeader=1`）」双 Tab，撤销后立即失效。
- **历史 CSV 导入**：在「报告」页点击「导入历史 CSV」，上传包含 `day,channel,device_type,path_template,pageviews,sessions,visitors,goal_conversions` 的文件，预览确认后写入隔离的历史汇总表。
