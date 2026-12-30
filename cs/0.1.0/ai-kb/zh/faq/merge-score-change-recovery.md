---
id: cs-faq-merge-score-change-recovery
locale: zh
feature: governance-and-recovery
related_tools:
  - getCustomerHealthHistory
  - listCsCustomers
  - listCsRenewals
last_verified: 2026-12-29
---

# 常见问题：客户合并、CSM 交接、评分换版与到期处理

## 适用角色
- CSM、客户成功主管、系统管理员。

## 常见问题解答
1. **客户合并会丢失服务实例或形成循环合并吗？**
   - 不会。合并前服务端校验目标客户有效且禁止自合并/循环链；被合并客户标记 `merged` 并保留别名，其名下所有服务实例、联系人与历史记录平滑归属至目标客户。
2. **CSM 离职或调岗转交时，历史绩效主体会被篡改吗？**
   - 不会。转交前系统提供待办预览（受影响成功计划、未完成行动项与待续约周期），确认转交后仅更新当前负责人，历史已完成里程碑、历史健康快照与历史跟进记录保留原主体快照。
3. **发布新版评分卡会改写上个月的健康分吗？**
   - 不会。每次快照绑定当时的 `scorecard_version_id` 并不可覆盖，仅对之后新计算的预览与快照生效。
4. **指标录错了怎么办？**
   - 通过 `recordCsMetrics` 提交同一 `source_key` 的新修订版本（`revision_no + 1`），系统追加写入并保留原修订轨迹，不直接抹除历史记录。
5. **服务期已到但客户还在走签批流程，会被系统自动判流失吗？**
   - 不会。续约周期进入 `pending_confirmation` 等待人工核实，需正式续签来源或双人确认后才定性为 `renewed`、`churned` 或带复访日的 `deferred`。

## 禁止行为与脱敏反例
- 禁止手工修改数据库覆盖历史健康快照或审计日志。
- 脱敏反例：交接清单预览仅展示业务客户编号与待办数，不附带未授权的个人联系方式。
