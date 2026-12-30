---
id: queue-workflow.howto
title: 排队叫号操作指南：配置网点、批量导入、窗口叫号与投屏部署
type: howto
feature: queue
scope: end-user
locale: zh
aliases:
  - 怎么配置叫号网点和窗口
  - 如何批量导入队列和窗口 CSV
  - 如何开启大厅投屏与手机取号
related_tools: [getQueueLoad, getWindowStats, estimateWait, getDaySummary]
related_pages: [application]
prerequisites:
  - 具备网点管理员、大堂经理或窗口人员身份
last_verified: "0.1.0"
---

# 排队叫号操作指南

## 1. 快速开站与复制模板
1. 进入「网点与投屏」标签页，点击「新建网点」或选择已有模板点击「复制模板」。
2. 在右侧抽屉设置网点名称、关联组织部门、IANA 时区（如 `Asia/Shanghai`）、营业时段、午休时段、停发线及默认优先比例（默认 `3:1`）。
3. 匿名远程取号默认关闭，仅在允许顾客通过墙贴码扫码远程取号时开启。

## 2. CSV 批量导入业务与窗口示例
在「网点与投屏」中打开「CSV 导入」抽屉，支持 UTF-8 BOM CSV：
- 队列列：`kind,code,name,prefix,stop_issue_time,max_waiting,priority_enabled`
  - 示例：`queue,Q-GEN,综合受理,A,17:30,120,true`
- 窗口列：`kind,code,name,zone,skill_prefixes`
  - 示例：`window,W01,1号综合窗,大厅东区,A|B`

导入前会预览新增/更新/重复及错误行，不执行任何表格公式。

## 3. 窗口台日常叫号
1. 切换至「窗口台」，选择所属网点与当前窗口。
2. 点击「呼叫下一位」（聚焦工作区时快捷键 `N`），系统以原子事务领票并推送到投屏。
3. 顾客到窗后点击「开始服务」（`S`），办结点击「完成服务」（`C`）；未到场可「重呼」（`R`）或标记「过号」（`M`）。
4. 遇到高峰积压时，点击「积压转任务」预填窗口与等待数，在确认弹窗中提交给增援成员。

## 4. 三类二维码与网页嵌入
在「网点与投屏」签发授权后，打开分享弹窗：
- **取号墙贴/取号机**：`/apps/queue/kiosk/{token}`，支持 58/80mm 小票打印与匿名取号。
- **大厅只读投屏**：`/apps/queue/screen/{token}`，首次打开点击「开启语音」即可使用浏览器本地语音合成与提示音。
- **顾客手机候号**：取号后自动生成独立凭证链接 `/apps/queue/ticket/{ticketToken}`。
三类页面均支持 `?embed=1&hideHeader=1&theme=light|dark&lang=zh|en`。
