---
id: uptime-usage.howto
title: 如何配置监控项、故障通告与公开状态页
type: howto
feature: uptime
scope: end-user
locale: zh
aliases:
  - 怎么添加 HTTP 或 TCP 监控
  - 怎么使用 Heartbeat 心跳上报
  - 怎么分享和嵌入公开状态页
related_tools: []
related_pages: [application]
prerequisites:
  - 已在 DooTask 应用中心打开「服务巡检」
last_verified: "0.1.0"
---

# 如何配置监控项、故障通告与公开状态页

## 1. 新建监控项与立即探测
1. 在「监控总览」点击右上角「新建监控」，选择协议类型（HTTP/HTTPS、TCP、DNS 或 Heartbeat），填写目标地址、分组、巡检间隔（60s/180s/300s/600s）、超时与防抖次数。
2. Heartbeat 类型创建后会生成专属推入 URL（`/apps/uptime/api/public/push/<token>`），内网脚本或定时任务只需定期 `curl` 该地址即可保活。
3. 点击任意监控项可打开右侧详情抽屉，查看响应时间折线图、巡检日志、执行「立即探测」或一键创建应急任务。

## 2. 发布故障与维护通告
- 切换至「故障与维护」页签，查看系统自动记录的宕机事件与 MTTR，或点击「发布通告」创建故障排查通告与计划维护窗口。
- 进入事件详情后可按「调查中 → 已定位 → 监控观察 → 已恢复」持续追加时间线进展。

## 3. 配置公开状态页与告警策略
- 切换至「状态页与告警」页签，可编辑默认 `main` 或新建公开状态页，上传 PNG/JPG/WebP/GIF 品牌 Logo，一键复制公开直链或 `<iframe>` 嵌入代码。
- 在告警策略中配置接收成员/群组或启用 `oncall` 联动，点击「发送测试告警」验证通道连通性；同时可按时间范围导出月度 SLA `.xlsx` 报表。
