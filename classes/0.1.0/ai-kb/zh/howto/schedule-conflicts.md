---
id: classes-howto-schedule-conflicts
locale: zh
feature: scheduling
related_tools:
  - previewTeachingSchedule
  - listTeachingSessions
last_verified: "2026-12-29"
---

# 周期排课、半开区间冲突、跨校区缓冲与夏令时规则

## 角色前提
- 排课预检（`previewTeachingSchedule`）：教务主管、排课员及受权试算工具。
- 正式落库排课、发布、调课与代课：仅限授权教务人员人工复核确认。

## 操作步骤
1. 调用 `previewTeachingSchedule` 传入班级、校区、教室、教师、时区、开始/结束时刻与重复周数。
   输入例：`{"class_id":"cls_p01","campus_id":"cmp_sh","room_id":"rm_sh_a","teacher_id":"tch_qinyu","timezone":"Asia/Shanghai","start_at":"2027-03-01T01:00:00Z","end_at":"2027-03-01T01:45:00Z","repeat_weeks":1}`。
2. 检查返回的冲突解释与可用时间候选：
   - **半开区间 `[start, end)`**：09:00–09:45 与 09:45–10:30 紧接允许；09:30–10:15 重叠被阻断。
   - **跨校区交通缓冲**：同教师跨上海/苏州两校区排课，间隔不足 90 分钟将被阻断。
   - **夏令时保护**：如在 `America/New_York` 弹簧跳变不存在的本地时刻（如 `2027-03-14T02:30`）或秋季回拨歧义时刻未显式指定 UTC 偏移，服务端返回 `422`，绝不自动静默偏移。
3. 教务员确认预览摘要后在界面提交排课，SQLite 串行事务防止双人并发抢占同一教室。

## 预期结果
- 预览与正式发布使用完全一致的 UTC 范围；无冲突时生成 `planned` 课次，发布后冻结名单与消课规则。

## 失败恢复
- 遇到 `409` 冲突时查看冲突对象（教师/教室/学员/交通缓冲）并选用返回的候选时段或更换教室/代课教师。

## 禁止行为与脱敏反例
- **禁止**承诺“全局最优自动排课”或自动静默修改夏令时时刻。
- **反例**：在冲突报错中暴露其他班级未成年学员的完整个人信息（仅返回脱敏冲突原因与时间段）。
