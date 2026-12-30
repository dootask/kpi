---
id: timesheet-overview.concept
title: 工时与资源负荷是什么
type: concept
feature: timesheet
scope: end-user
locale: zh
aliases:
  - 工时与资源负荷插件有什么功能
  - timesheet 插件介绍
  - 如何统计团队人天和成员负荷
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 timesheet 插件
negative:
  - 暂不支持与财务薪酬系统自动结算发薪
  - 未安装 timesheet 插件时无法使用本功能
last_verified: "0.1.0"
---

# 工时与资源负荷是什么

## 定义
工时与资源负荷（`timesheet`）是 DooTask 的团队工时填报、周报审批与资源负荷分析插件，帮助成员高效记录项目/任务耗时，帮助管理者实时掌握团队饱和度与跨项目人天投入。

## 核心能力
- **顶部常驻一键计时器**：联动 DooTask 真实项目与任务（支持手工输入任务名），开启计时后服务端持久化，刷新页面或切走再回来继续计时不丢；停止计时自动结算写入今日工时。
- **我的周工时网格**：按自然周（周一至周日）快速录入每日工时、编辑备注与可计费标记，支持复制上周排期结构，一键提交本周审批；窄屏自动切换为色块卡片录入。
- **周报审批中心（管理员）**：支持按待审批/已通过/已驳回筛选，展开查看每日明细与项目分布，支持逐条或批量通过、填写原因驳回及解锁退回草稿，并实时同步管理员菜单角标。
- **资源负荷与跨项目报表**：成员周负荷看板（正常 / 饱和 / 超载 / 偏低）与跨项目人天统计（8 小时 = 1 人天、可计费占比），支持一键导出 CSV。
- **机器人主动通知与漏填提醒**：通过「工时助手」机器人发送周报提交/审批结果通知，并支持配置每周定时漏填提醒。

## 相关
- 入口在哪：[[timesheet-entry.menu-map]]
- 计时与填报周工时：[[timesheet-track-and-submit.howto]]
- 审批与负荷报表：[[timesheet-approvals-and-reports.howto]]
