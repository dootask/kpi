---
id: uptime-overview.concept
title: 服务巡检与状态页是什么
type: concept
feature: uptime
scope: end-user
locale: zh
aliases:
  - 服务巡检插件有什么功能
  - uptime 是干什么的
  - 怎么做网站和内网服务状态监控
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 uptime 插件
negative:
  - 暂不支持 APM 链路追踪或容器日志采集
last_verified: "0.1.0"
---

# 服务巡检与状态页是什么

## 定义
服务巡检与状态页（`uptime`）是 DooTask 的企业主动探活监控与对外公开状态页插件，集成多协议巡检、SSL 证书到期预警、故障与计划维护通告及 90 天 SLA 状态页发布能力。

## 核心能力
- **四类主动/被动监控**：支持 HTTP/HTTPS（期望状态码、关键字校验、自定义请求头与 SSL 证书剩余天数检测）、TCP 端口连通性、DNS 解析校验及 Heartbeat 心跳上报（`/api/public/push/<token>`）。
- **防抖告警与故障管理**：支持配置连续失败阈值防抖，状态翻转自动创建故障事件、恢复后自动计算 MTTR，支持人工发布维护窗口与时间线进度更新。
- **DooTask 深度联动**：故障与 SSL 到期（30/14/7 天）自动通过机器人发送告警卡片；支持一键发起应急/复盘任务（`addTask`）、可选联动 `oncall` 值班人，未解决故障数同步菜单角标。
- **公开状态页与报表导出**：支持创建免登录 90 天 SLA 公开状态页（`/apps/uptime/s/<slug>`）与 `?embed=1` iframe 嵌入，并支持导出双工作表月度 SLA Excel（`.xlsx`）报表。
