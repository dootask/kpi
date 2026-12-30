---
id: helpdesk-tickets-and-sla.howto
title: 如何受理、流转工单并配置 SLA 告警
type: howto
feature: helpdesk
scope: end-user
locale: zh
aliases:
  - 怎么处理工单
  - 怎么设置 SLA 规则
  - 怎么把工单转成 DooTask 任务
related_tools: []
related_pages: [application]
prerequisites:
  - 具备坐席或管理员权限
last_verified: "0.1.0"
---

# 如何受理、流转工单并配置 SLA 告警

1. **受理与指派**：在「工单工作台」点击工单打开详情抽屉，可点击「我来受理」或「选择坐席」指派处理人，并切换状态、优先级与分类队列。
2. **双轨沟通**：在时间线底部切换「公开回复」或「内部备注」，可插入常用快捷回复模板并上传截图附件。公开回复将自动结束首次响应 SLA 计时。
3. **协同研发转任务**：点击详情顶部「转为 DooTask 任务」，系统将唤起主程序原生新建任务弹窗并自动预填工单号、提交人、SLA 与沟通摘要。
4. **配置 SLA 与队列**：切换到顶部「策略与配置」页签，调整 P0–P3 的首次响应与解决分钟数并保存；系统每分钟自动扫描并发送机器人预警/超时告警。
