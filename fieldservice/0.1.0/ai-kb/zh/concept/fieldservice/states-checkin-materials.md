---
id: fieldservice-states-and-checkin.concept
title: 任务状态机、签到可信度与材料守恒规则
type: concept
feature: fieldservice
scope: end-user
locale: zh
aliases:
  - 外勤任务状态有哪些
  - 签到可信度怎么判定
  - 材料守恒公式是什么
  - 为什么超额材料变成待审草稿
related_tools: [getDashboard, getSlaMetrics]
related_pages: [application]
prerequisites: []
negative: []
last_verified: "0.1.0"
---

# 任务状态、签到可信度与材料守恒

## 任务状态流转
标准主链路：`草稿 (draft)` → `已分派 (assigned)` → `出发中 (en_route)` → `已到场 (on_site)` → `作业中 (working)` → `待客户确认 (pending_customer)` → `已完工 (completed)`。
分支终态/回流：`已取消 (cancelled)`、`需返工 (revisit_required)`。

## 签到可信度与时间不变量
- **严格时间顺序**：满足 `arrival_at >= depart_at` 与 `leave_at >= arrival_at`。手工补录时间必须填写补录原因。
- **重复到场幂等**：同一任务重复提交到场事件仅记录一次，避免重复计时。
- **GPS 可信度分级**：正常高精度 GPS 签到标为「高可信 (`high`)」；地库或无定位权限时允许采用现场拍照或客户一次性验证码兜底，但必须填写低可信原因并标记「低可信 (`low`)」。

## 材料守恒与超额待审
每条领用材料严格遵守守恒公式：`授权额度 (authorized) + 已批追加 (approved_extra) = 已用 (used) + 退回 (returned) + 剩余 (remaining)`。
若技师实际消耗超出当前授权额度（例如授权 1 条皮带但需使用 2 条），超额部分不会被直接记账，而是自动生成「待审追加草稿 (`pending_approval`)」，待调度主管在线审批后方可计入并解锁完工。
