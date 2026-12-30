---
id: insurance-howto-first-claim-import
locale: zh
feature: onboarding-policy-and-claim
related_tools:
  - createInsurancePolicyDraft
  - previewImport
  - createInsuranceIncidentDraft
  - previewIncidentCoverage
last_verified: 2026-12-29
---

# 快速开始：保单建档、批量导入预检与事故报案立项

## 角色前提
- 经办人（`handler`）可起草保单与事故记录；独立复核人（`reviewer`）负责原单核对激活。

## 操作步骤
1. **起草保单或续保新期**：调用 `createInsurancePolicyDraft` 录入保单号、保险人、被保险主体、起止日期、币种及险别限额；续保传 `renew: true` 自动生成 `term_no + 1`。
2. **批量导入预检**：使用 `previewImport` 校验 CSV/JSON 批次，确认 `error_rows === 0` 后由授权人员在界面确认提交，失败行阻断提交以防半张单据。
3. **独立复核生效**：由非起草人的独立复核人核对原单条款后激活，不可自建自核。
4. **事故登记与多保单候选匹配**：调用 `createInsuranceIncidentDraft` 录入最小事故事实，再调用 `previewIncidentCoverage` 查看在保与已届满保单的保障期候选结果。

## 输入示例与预期
- 输入：`createInsurancePolicyDraft` 传入 `policy_code: "BX-2027-C02"`、`insurer: "东海财产保险（演示）"`、`insured_ref: "澜川设备制造有限公司"`、`start_at: "2027-01-01T00:00:00Z"`、`end_at: "2027-12-31T23:59:59Z"`。
- 预期：返回状态为 `draft` 的新保单草稿，等待双人核对激活。

## 失败与恢复
- 重复 `Idempotency-Key` 搭配不同载荷返回 `409 IDEMPOTENCY_PAYLOAD_MISMATCH`，更换幂等键即可重试。
- 保单起止时间倒挂返回 `400 INVALID_POLICY_TERM`，更正日期后重新提交。

## 禁止行为与脱敏反例
- 禁止 AI 助手绕过双人复核直接激活保单或提交批量导入；禁止在普通事故描述栏粘贴真实病历原文。
- 脱敏反例：事故地点仅填写脱敏区域如「苏州二号成品库东区」，不写个人家庭住址。
