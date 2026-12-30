---
id: helpdesk-overview.concept
title: 工单中心是什么
type: concept
feature: helpdesk
scope: end-user
locale: zh
aliases:
  - 工单中心插件有什么功能
  - helpdesk 是干什么的
  - 怎么做内部支持台和客户工单
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 helpdesk 插件
negative:
  - 暂不支持外部邮件自动转工单或电话呼叫中心集成
last_verified: "0.1.0"
---

# 工单中心是什么

## 定义
工单中心（`helpdesk`）是 DooTask 的企业级支持台与工单流转插件，适用于 IT 运维支持、客户售后服务与跨部门协作受理。

## 核心能力
- **支持台工作台**：支持全部工单、待我处理、未分配、SLA 预警/超时、我提交的多视图筛选，以及按状态、优先级、分类队列与关键词检索。
- **双轨沟通与研发协同**：支持「公开回复」（客户可见并自动结束首次响应 SLA）与「内部备注」（琥珀色高亮、仅内部坐席可见）；支持一键唤起 DooTask 原生「新建任务」弹窗，将工单转为研发任务。
- **对外免登录门户**：提供 `/apps/helpdesk/portal` 公开提单页与 `/apps/helpdesk/track/<查询码>` 进度跟踪页，支持访客追问、上传截图附件以及解决后的 1–5 星满意度评价（CSAT）。
- **SLA 策略与主动告警**：可按 P0–P3 配置首次响应与解决 SLA；后台每分钟扫描并在剩余 20%（预警）或超时时通过「工单中心」机器人主动私信提醒，并实时同步待处理角标数。
- **统计看板与导出**：提供 SLA 达标率、平均解决时长、满意度均分、队列/优先级分布、近 7 天趋势、坐席工作量榜与 CSV 导出。
