---
id: samples-faq-custody-version-recovery
locale: zh
feature: custody-version-recovery
related_tools:
  - getSampleMetrics
  - countSampleRoom
  - listAuditEvents
last_verified: "2027-03-25"
---

# 常见问题：实物守恒、并发争抢、外链撤销与盘点恢复

## 角色前提
- 全部授权成员可调用 `getSampleMetrics` 查看分列的版次确认指标与实物去向守恒桶；盘点（`countSampleRoom`）与审计查询（`listAuditEvents`）需相应权限。

## 常见问题解答
1. **为什么总实物数与 10 个状态桶必须相等？**
   - 守恒不变量：`有效验收入库 = 在库可用 + 在库预留 + 隔离待处置 + 封样 + 在借 + 在途 + 客户处 + 客户留样 + 已报废 + 已确认遗失`。十个桶严格互斥，隔离品与预留品均单列，绝不重复计数。
2. **两人同时把同一件实物寄样和借样会怎样？**
   - 后端在 `BEGIN IMMEDIATE` 事务内写入 `unit_claims(unit_id PRIMARY KEY)`，仅最先提交的一方成功，另一方立即收到 `409 UNIT_CLAIM_CONFLICT`。
3. **盘点发现少了 1 件实物，系统会自动删除吗？**
   - **不会**。`countSampleRoom` 仅冻结截点应有清单并标记 `missing_units` 进入 `discrepancy_pending` 调查状态，严禁自动删除或补造实物码。
4. **已遗失的样品后来找回了怎么办？**
   - 发起 `loss_recovery` 处置申请并经独立审批人批准，实物恢复 `available` 的同时永久保留原遗失事件与审计记录。
5. **外链撤销后，客户已经打开的网页还能提交吗？**
   - 不能。撤销立即写入 `revoked_at`，服务端在提交与刷新时强制校验并返回 `409 GRANT_REVOKED`。

## 失败恢复与审计
- 任意异常或备份恢复后，可依据追加写 `custody_events` 重建每件实物当前状态，并与 `getSampleMetrics` 的 `conservation_balanced` 核对一致；服务重启补扫逾期借样时按 `dedupe_key` 去重，仅生成一条催还记录。

## 禁止行为与脱敏反例
- **禁止**通过重新贴码覆盖旧实物去向，或由 AI 执行外链撤销、报废批准与盘点平账。
