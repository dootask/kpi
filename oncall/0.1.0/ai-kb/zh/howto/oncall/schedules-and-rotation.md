---
id: oncall-schedules-and-rotation.howto
title: 如何配置排班组并一键自动排班
type: howto
feature: oncall
scope: end-user
locale: zh
aliases:
  - 怎么自动排班
  - 如何新建排班组和班次模板
related_tools: []
related_pages: [application]
prerequisites:
  - 拥有排班管理员权限（由插件配置 ONCALL_ADMIN_USER_IDS 或 DooTask 管理员担任）
negative: []
last_verified: "0.1.0"
---

# 如何配置排班组并一键自动排班

## 步骤
1. 进入「排班组管理」标签页，点击「新建排班组」。
2. 填写排班组名称、标识（slug，用于开放接口查询）、轮转周期（按天或按周）、是否配备备值班人以及是否跳过周末。
3. 添加班次模板（如 `全天值守 00:00-24:00`、`早班 09:00-18:00`、`晚班 18:00-24:00`）。
4. 点击「选择成员」从 DooTask 通讯录挑选轮值人员，并用上下按钮调整轮转顺序，保存排班组。
5. 切回「排班日历」，点击「一键自动排班」，选择排班组、起止日期、起始轮值成员与填充策略（仅填空白日或覆盖已有排班），预览确认后即可批量生成。
