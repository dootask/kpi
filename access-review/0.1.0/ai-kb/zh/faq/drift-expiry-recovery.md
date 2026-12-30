---
id: access-review-faq-drift-expiry-zh
locale: zh
feature: drift-expiry-recovery
related_tools:
  - previewPermissionDrift
  - getPermissionReviewMetrics
last_verified: 2026-12-29
---

# 权限漂移、例外到期、部分快照与活动关闭口径 FAQ

## 角色前提
- 适用于复核活动负责人、审计观察员及系统管理员，用于核对统计口径与异常处理方案。

## 常见问题与标准口径
1. **复核期新增权限（权限漂移）会改变原活动覆盖率分母吗？**
   - 不会。调用 `previewPermissionDrift` 识别新增或变更权限后，由负责人发起独立补充复核；原活动的 `frozenGrantCount` 分母保持不变，漂移分母单列展示。
2. **为什么复核覆盖率已达 100%，活动仍然无法关闭？**
   - 调用 `getPermissionReviewMetrics` 可见复核覆盖率与回收完成率独立计算。例如 5 项已全决（100%），但 2 项应回收仅 1 项独立复验通过（50%），关闭门禁会返回 `422` 与阻断清单；若确需提前结束，仅能走正式「中止」流程并保留未完清单。
3. **外部顾问的限期例外到期后会发生什么？**
   - 系统不会自动修改第三方账号，而是在到期巡检或服务重启补扫时将例外标为 `expired`，并**唯一生成一次**补充复核任务（严格防重，不会重复建单）。
4. **部分快照里查不到某员工权限，能否直接标记已撤销？**
   - 严禁。当新快照 `isComplete: false`（如仅导出单个部门）时，缺失记录必须标为 `unknown`，不得充当撤权完成证据。

## 输入示例与预期
- **输入**：调用 `getPermissionReviewMetrics` 传入 `campaign_id=cmp-2027-q1`。
- **预期**：分别返回 `reviewCoverageRate`、`revocationCompletionRate`、`driftDenominator` 与三类异常账号计数。

## 禁止行为与脱敏反例
- **禁止**：手动改写数据库掩盖未复验任务或回写原活动分母。
- **反例**：服务重启后重复执行到期巡检，白岚的到期例外仍仅保留唯一一条补充复核记录。
