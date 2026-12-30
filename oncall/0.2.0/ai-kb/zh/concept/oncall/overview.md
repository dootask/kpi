---
id: oncall-overview.concept
title: 值班排班与轮值中心是什么
type: concept
feature: oncall
scope: end-user
locale: zh
aliases:
  - 值班排班插件有什么功能
  - oncall 插件介绍
  - 怎么查询今天谁值班
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 oncall 插件
negative:
  - 暂不支持对接外部电话语音自动外呼
  - 未安装 oncall 插件时无法使用本功能
last_verified: "0.2.0"
---

# 值班排班与轮值中心是什么

## 定义
值班排班与轮值中心（`oncall`）是 DooTask 的多团队值班排班与轮值管理插件，适用于线上运维 On-Call、客服早晚班与日常值守排班。

## 核心能力
- **今日值班总览与排班日历**：顶部高亮当前生效的主/备值班人卡片，点击头像或姓名可直接打开 DooTask 成员名片联系；支持周视图/月视图切换、单日微调覆盖与 Excel（.xlsx）双工作表与 CSV 排班表导出。
- **多排班组与一键自动轮转**：支持按天/按周轮转、自定义班次模板、主备双人配置及跳过周末，一键预览并批量生成排班。
- **自助换班/代班与菜单角标**：值班人可发起换班（互换班次）或代班（请同事顶班）申请，目标同事收到机器人卡片与实时菜单角标提醒，同意后原子更新排班表。
- **值班交接单与一键转任务**：记录本班次状态、摘要与遗留项，未闭环遗留项一键弹出 DooTask 新建任务窗口。
- **开放查询接口**：提供 `GET /apps/oncall/api/current-oncall?schedule=<slug_or_id>`，供主程序 AI 与告警/工单插件实时查询当前值班人。

## 相关
- 入口在哪：[[oncall-entry.menu-map]]
- 排班组与自动轮转：[[oncall-schedules-and-rotation.howto]]
- 换班与交接单：[[oncall-swaps-and-handovers.howto]]
