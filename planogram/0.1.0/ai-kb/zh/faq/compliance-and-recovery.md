---
id: planogram-faq-compliance-and-recovery
locale: zh
feature: compliance-metrics-recovery
related_tools:
  - getPlanogramMetrics
last_verified: 2026-12-29
---

# 合规率口径、分母规则与恢复说明

## 角色前提
- 适用角色：总部运营、区域督导、店长。指标自动按调用者授权区域范围过滤。

## 常见口径问答
1. **原始合规率与整改后合规率如何区分？**
   - 原始合规率固定反映首次到店巡检时的真实通过比例（例如 6 槽通过 4 槽为 `66.67%`）。
   - 整改复验通过后，仅更新整改后合规率，绝不把原始巡店成绩覆盖改写为 `100%`。
2. **必查槽位没有照片怎么办？**
   - 必查槽位缺失照片自动标记为 `unverified`（待核验），计入适用分母但不计入通过分子，并在看板单独列示“不可核验槽位数”。
3. **不适用槽位何时从分母剔除？**
   - 只有经总部管理员正式批准的 `visit_exemptions` 才允许剔除适用分母（例如 6 槽批准 1 槽不适用后，分母由 6 变为 5，4/5=`80.00%`），系统同时永久保留批准前口径、审批人与理由。
4. **未到店或未提交任务如何统计？**
   - 未完成与暂停任务在看板单独计数，不混入已提交巡店的分母，绝不把未检查视作通过。

## 查询示例
- 调用 `getPlanogramMetrics`，输入 `{"region_id": "east-china"}`
- 预期：返回 `raw_compliance_pct`、`post_fix_compliance_pct`、`missing_must_have_count`、`unverified_slot_count`、`incomplete_visit_count` 及分店明细。

## 失败与恢复
- 系统重启后自动恢复未完成的异步导出任务；备份恢复后可核对审计事件与文件摘要确保证据链完整。

## 禁止行为与脱敏反例
- 禁止越权查询未授权区域的门店计数或照片。
- 脱敏反例：导出或汇总趋势时应使用脱敏店码（如 `SH-CN-01`）而非个人隐私联系方式。
