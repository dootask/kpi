---
id: sop-faq-withdrawal-recovery-zh
locale: zh
feature: version-withdrawal-and-recovery
related_tools:
  - getSopRun
  - getSopMetrics
last_verified: 2026-12-29
---

# 紧急撤版、完结补正、离线缓存与周期防重常见问题

## 角色前提
- 紧急撤版仅限「版本审核发布人（version_publisher）」；查询运行态与统计分母可调用 `getSopRun` 与 `getSopMetrics`。

## 常见问题与处置
1. **已发布版本发现严重缺陷如何紧急撤回？**
   - 审核发布人先执行撤版影响预览，确认受影响运行中实例后执行紧急撤版。系统将版本置为 `withdrawn`，并将受影响运行实例立即暂停（`paused`），同时保留原绑定版本号，绝不无声升级运行中版本。
2. **已完结执行单发现备注笔误如何纠正？**
   - 已完结实例的历史签名、照片与实测值不可覆盖或删除。由班次负责人/复核人追加补正记录（Amendment），写明纠错原因、变更增量与批准人，原始记录仍完整保留供审计追溯。
3. **离线草稿换人登录会不会串号？**
   - 移动端离线草稿按「用户 ID + 实例 ID + 版本 ID」隔离存储，切换账号自动隔离，不会展示前人未提交缓存；重连提交前由服务端二次校验撤权与版本状态。
4. **周期任务遇到进程重启会重复建单吗？统计分母怎么算？**
   - 周期执行单在数据库层通过 `(workspace_id, site_id, schedule_id, schedule_occurrence)` 唯一索引防重，进程重启补扫不会生成重复单。
   - 调用 `getSopMetrics` 时，执行完成率分母为当期到期**非取消**实例（例如 5 单到期、4 完成、1 未完 = 80%），取消单单独列示不稀释或美化分母。

## 示例输入与预期
- **输入**：`getSopMetrics()`。
- **预期**：返回 `execution.dueNonCancelled = 5`、`execution.completed = 4`、`execution.completionRatePct = 80`、`execution.cancelledSeparate = 1` 及各版本签收覆盖率。

## 失败恢复
- 切勿通过手工改库修改已完结步骤值或删除撤版记录；所有纠错走 Amendment 或新开合规版本执行单。

## 禁止行为与脱敏反例
- **禁止**：撤版后强行恢复旧版执行单继续提交；通过删除或隐藏失败单美化完成率。
- **反例**：某站点将当日取消的早班单计入分母或直接删除异常暂停单，系统通过独立 `cancelledSeparate` 与不可删审计日志防止口径失真。
